import { once } from 'node:events';
import { AudioPlayerStatus, createAudioPlayer } from '@discordjs/voice';
import { openAudio } from './ytdlp.js';

/** One server's queue. Plays tracks in order, then calls onEnd once. */
export class Session {
  queue = [];
  current = null;
  player = createAudioPlayer();
  #abort = new AbortController();

  constructor({ onPlay, onError, onEnd, open = openAudio }) {
    Object.assign(this, { onPlay, onError, onEnd, open });
    this.player.on('error', (err) => console.error('player:', err.message));
  }

  async run() {
    while ((this.current = this.queue.shift())) {
      this.#abort = new AbortController();
      const { signal } = this.#abort;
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

  skip() {
    this.#abort.abort();
  }

  stop() {
    this.queue.length = 0;
    this.skip();
  }
}
