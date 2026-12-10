import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { PassThrough } from 'node:stream';
import { promisify } from 'node:util';
import { createAudioResource, demuxProbe } from '@discordjs/voice';

const YTDLP = process.env.YTDLP_PATH || 'yt-dlp';
const MAX_PLAYLIST = 100;
// --use-extractors stops members from making the bot fetch non-YouTube URLs, e.g. devices on your home network.
const BASE_ARGS = ['--ignore-config', '--no-warnings', '--js-runtimes', 'node', '--use-extractors', 'youtube.*'];

export function toTarget(query, source) {
  query = query.trim();
  if (/^https?:\/\//i.test(query)) return { target: query, limit: MAX_PLAYLIST };
  if (source === 'ytmusic') {
    return { target: `https://music.youtube.com/search?q=${encodeURIComponent(query)}#songs`, limit: 1 };
  }
  return { target: `ytsearch1:${query}`, limit: 1 };
}

export function toTracks(info) {
  return (info.entries ?? [info])
    .filter((e) => /^[\w-]{11}$/.test(e?.id ?? '')) // drops channels and nested playlists
    .map((e) => ({
      title: e.title || e.id,
      duration: e.duration ?? null,
      url: `https://www.youtube.com/watch?v=${e.id}`,
    }));
}

export const errorLine = (stderr) =>
  stderr.split('\n').findLast((l) => l.startsWith('ERROR:'))?.slice(7, 300).trim() || 'yt-dlp failed';

export async function findTracks(query, source) {
  const { target, limit } = toTarget(query, source);
  const args = [...BASE_ARGS, '--flat-playlist', '--no-playlist', '-I', `1:${limit}`, '-J', '--', target];
  try {
    const { stdout } = await promisify(execFile)(YTDLP, args, { timeout: 60_000, maxBuffer: 50 << 20 });
    return toTracks(JSON.parse(stdout));
  } catch (err) {
    throw new Error(err.killed ? 'YouTube took too long to answer' : errorLine(err.stderr || ''), { cause: err });
  }
}

/**
 * Streams a track; aborting the signal kills yt-dlp. Rejects if yt-dlp exits without producing audio.
 * If yt-dlp fails after audio started (e.g. YouTube cut the download), the stream just ends early,
 * so the error is left in resource.metadata.error for the caller to check once playback ends.
 */
export async function openAudio(url, signal) {
  const proc = spawn(
    YTDLP,
    [...BASE_ARGS, '--quiet', '-f', 'bestaudio[acodec=opus]/bestaudio/best', '-o', '-', '--', url],
    { signal, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let stderr = '';
  const status = { error: null };
  proc.stderr.on('data', (d) => { stderr = (stderr + d).slice(-4000); });
  proc.on('error', (err) => { if (err.name !== 'AbortError') console.error('yt-dlp:', err.message); });
  proc.on('close', (code) => {
    if (!code || signal.aborted) return;
    console.error(`yt-dlp exited ${code}: ${stderr}`);
    status.error = new Error(errorLine(stderr));
  });

  // Read ahead of playback so YouTube doesn't drop a slow or paused download.
  const audio = proc.stdout.pipe(new PassThrough({ highWaterMark: 32 << 20 }));
  await Promise.race([
    once(audio, 'readable', { signal }),
    once(proc, 'close', { signal }),
  ]);
  if (!audio.readableLength) throw new Error(errorLine(stderr));

  const { stream, type } = await demuxProbe(audio);
  signal.throwIfAborted();
  return createAudioResource(stream, { inputType: type, metadata: status });
}
