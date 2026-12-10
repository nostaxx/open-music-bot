import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { AudioPlayerStatus, createAudioPlayer } from '@discordjs/voice';
import { openAudio } from './ytdlp.js';

/** One server's queue. Plays tracks in order, waits idleMs for more, then calls onEnd once. */
export class Session {
  queue = [];
  current = null;
  player = createAudioPlayer();
  #abort = new AbortController();
  #stopped = false;

  constructor({ onPlay, onError, onEnd, open = openAudio, idleMs = 5 * 60_000 }) {
    Object.assign(this, { onPlay, onError, onEnd, open, idleMs });
    this.player.on('error', (err) => console.error('player:', err.message));
  }

  async run() {
    while (!this.#stopped) {
      this.current = this.queue.shift() ?? null;
      this.#abort = new AbortController();
      const { signal } = this.#abort;
      if (!this.current) {
        await sleep(this.idleMs, null, { signal }).catch(() => {}); // add() and stop() end the wait early
        if (!this.queue.length) break;
        continue;
      }
      try {
        this.player.play(await this.open(this.current.url, signal));
        this.onPlay(this.current);
        await once(this.player, AudioPlayerStatus.Idle, { signal });
      } catch (err) {
        if (!signal.aborted) this.onError(this.current, err);
      } finally {
        this.#abort.abort();
        this.player.stop(true);
      }
    }
    this.onEnd();
  }

  add(tracks) {
    this.#stopped = false;
    this.queue.push(...tracks);
    if (!this.current) this.#abort.abort();
  }

  /** Returns false if there is nothing to skip. */
  skip() {
    if (!this.current) return false;
    this.#abort.abort();
    return true;
  }

  stop() {
    this.#stopped = true;
    this.queue.length = 0;
    this.#abort.abort();
  }
}
