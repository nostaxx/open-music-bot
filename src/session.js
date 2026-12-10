import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { AudioPlayerStatus, createAudioPlayer } from '@discordjs/voice';
import { openAudio } from './ytdlp.js';

/** One server's queue. Plays tracks in order, waits idleMs for more, then calls onEnd once. */
export class Session {
  queue = [];
  current = null;
  loop = 'off'; // 'off' | 'track' | 'queue'
  player = createAudioPlayer();
  #abort = new AbortController();
  #stopped = false;
  #requeued = false; // skipTo already put the current song back in the loop

  constructor({ onPlay, onError, onEnd, open = openAudio, idleMs = 5 * 60_000 }) {
    Object.assign(this, { onPlay, onError, onEnd, open, idleMs });
    this.player.on('error', (err) => console.error('player:', err.message));
  }

  async run() {
    while (!this.#stopped) {
      this.current = this.queue.shift() ?? null;
      this.#abort = new AbortController();
      this.#requeued = false;
      const { signal } = this.#abort;
      if (!this.current) {
        await sleep(this.idleMs, null, { signal }).catch(() => {}); // add() and stop() end the wait early
        if (!this.queue.length) break;
        continue;
      }
      let played = false;
      let failed = false;
      try {
        const resource = await this.open(this.current.url, signal);
        this.player.play(resource);
        this.onPlay(this.current);
        await once(this.player, AudioPlayerStatus.Idle, { signal });
        if (resource?.metadata?.error) throw resource.metadata.error; // cut short: report it, don't loop it
        played = true;
      } catch (err) {
        if (!signal.aborted) {
          failed = true;
          this.onError(this.current, err);
        }
      } finally {
        this.#abort.abort();
        this.player.stop(true);
      }
      // Track loop replays only a finished song, so skip moves on; queue loop keeps skipped songs too.
      if (this.#stopped || failed) continue;
      if (this.loop === 'track' && played) this.queue.unshift(this.current);
      if (this.loop === 'queue' && !this.#requeued) this.queue.push(this.current);
    }
    this.onEnd();
  }

  add(tracks, next = false) {
    this.#stopped = false;
    if (next) this.queue.unshift(...tracks);
    else this.queue.push(...tracks);
    if (!this.current) this.#abort.abort();
  }

  /** Returns false if there is nothing to skip. */
  skip() {
    if (!this.current) return false;
    this.#abort.abort();
    return true;
  }

  /** Skips to queue position n (1-based). Returns false if there is no such position. */
  skipTo(n) {
    if (!this.current || n > this.queue.length) return false;
    const passed = this.queue.splice(0, n - 1);
    if (this.loop === 'queue') {
      this.queue.push(this.current, ...passed); // keeps the loop order: current song, then the ones passed over
      this.#requeued = true;
    }
    return this.skip();
  }

  /** Removes queue position n (1-based) and returns that track, or undefined. */
  remove(n) {
    return this.queue.splice(n - 1, 1)[0];
  }

  /** Moves the track at position from to position to (1-based). Returns it, or undefined. */
  move(from, to) {
    const [track] = this.queue.splice(from - 1, 1);
    if (track) this.queue.splice(to - 1, 0, track);
    return track;
  }

  shuffle() {
    for (let i = this.queue.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.queue[i], this.queue[j]] = [this.queue[j], this.queue[i]];
    }
  }

  stop() {
    this.#stopped = true;
    this.queue.length = 0;
    this.#abort.abort();
  }
}
