import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { Session } from '../src/session.js';
import { errorLine, toTarget, toTracks } from '../src/ytdlp.js';

test('queries become a search or a link', () => {
  assert.equal(toTarget(' daft punk ').target, 'ytsearch1:daft punk');
  assert.equal(toTarget('a&b', 'ytmusic').target, 'https://music.youtube.com/search?q=a%26b#songs');
  assert.equal(toTarget('https://youtu.be/LrM_Y39Gmhk', 'ytmusic').target, 'https://youtu.be/LrM_Y39Gmhk');
});

test('only videos become tracks', () => {
  const video = { id: 'LrM_Y39Gmhk', title: 'Song', duration: 131 };
  const track = { title: 'Song', duration: 131, url: 'https://www.youtube.com/watch?v=LrM_Y39Gmhk' };
  assert.deepEqual(toTracks(video), [track]);
  assert.deepEqual(toTracks({ entries: [null, { id: 'PL123' }, video] }), [track]);
});

test('the yt-dlp error is extracted', () => {
  assert.equal(errorLine('WARNING: x\nERROR: [youtube] gone\n'), '[youtube] gone');
});

function fakeSession(open, idleMs = 5) {
  const log = [];
  let ended;
  const done = new Promise((resolve) => { ended = resolve; });
  const session = new Session({
    open,
    idleMs,
    onPlay: (t) => log.push(`play ${t.url}`),
    onError: (t, err) => log.push(`error ${t.url} ${err.message}`),
    onEnd: ended,
  });
  session.player = Object.assign(new EventEmitter(), { play() {}, stop() {} });
  session.add([{ url: 'a' }, { url: 'b' }, { url: 'c' }]);
  return { session, log, done };
}
const tick = () => new Promise(setImmediate);

test('a broken track is reported and the queue continues; skip advances', async () => {
  const { session, log, done } = fakeSession(async (url) => { if (url === 'a') throw new Error('gone'); });
  session.run();
  await tick();
  session.skip();
  await tick();
  session.player.emit('idle');
  await done;
  assert.deepEqual(log, ['error a gone', 'play b', 'play c']);
});

test('an empty queue waits for more songs, and stop ends the wait', async () => {
  const { session, log, done } = fakeSession(async () => {}, 60_000);
  session.queue.length = 0;
  session.run();
  await tick();
  assert.equal(session.skip(), false);
  session.add([{ url: 'late' }]);
  await tick();
  session.player.emit('idle');
  await tick();
  assert.equal(session.current, null);
  session.stop();
  await done;
  assert.deepEqual(log, ['play late']);
});

test('stop while a track is loading ends quietly', async () => {
  const { session, log, done } = fakeSession((_, signal) =>
    new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))));
  session.run();
  session.stop();
  await done;
  assert.deepEqual(log, []);
});

test('loop track replays a finished song, and skip moves on', async () => {
  const { session, log, done } = fakeSession(async () => {});
  session.loop = 'track';
  session.run();
  await tick();
  session.player.emit('idle');
  await tick();
  session.skip();
  await tick();
  session.loop = 'off';
  session.player.emit('idle');
  await tick();
  session.player.emit('idle');
  await done;
  assert.deepEqual(log, ['play a', 'play a', 'play b', 'play c']);
});

test('loop queue keeps finished and skipped songs but drops broken ones', async () => {
  const { session, log } = fakeSession(async (url) => { if (url === 'b') throw new Error('gone'); });
  session.loop = 'queue';
  session.run();
  await tick();
  session.skip();
  await tick();
  session.player.emit('idle');
  await tick();
  assert.deepEqual([session.current.url, ...session.queue.map((t) => t.url)], ['a', 'c']); // a is playing again
  session.stop();
  assert.deepEqual(log, ['play a', 'error b gone', 'play c', 'play a']);
});

test('a song cut short is reported and not looped', async () => {
  const { session, log, done } = fakeSession(async (url) => (url === 'a' ? { metadata: { error: new Error('cut') } } : {}));
  session.loop = 'track';
  session.run();
  await tick();
  session.player.emit('idle');
  await tick();
  session.loop = 'off';
  session.player.emit('idle');
  await tick();
  session.player.emit('idle');
  await done;
  assert.deepEqual(log, ['play a', 'error a cut', 'play b', 'play c']);
});

test('skipTo in queue loop keeps the loop order', async () => {
  const { session } = fakeSession(async () => {});
  session.add([{ url: 'd' }]);
  session.loop = 'queue';
  session.run();
  await tick();
  session.skipTo(3);
  await tick();
  assert.deepEqual([session.current.url, ...session.queue.map((t) => t.url)], ['d', 'a', 'b', 'c']);
  session.stop();
});

test('queue editing: play next, move, remove, skipTo, shuffle', async () => {
  const { session, log } = fakeSession(async () => {});
  const urls = () => session.queue.map((t) => t.url);
  session.add([{ url: 'n' }], true);
  assert.deepEqual(urls(), ['n', 'a', 'b', 'c']);
  assert.equal(session.move(4, 1).url, 'c');
  assert.deepEqual(urls(), ['c', 'n', 'a', 'b']);
  assert.equal(session.remove(2).url, 'n');
  assert.equal(session.remove(9), undefined);
  session.shuffle();
  assert.deepEqual(urls().sort(), ['a', 'b', 'c']);
  session.queue.sort((x, y) => x.url.localeCompare(y.url));
  assert.equal(session.skipTo(1), false); // nothing playing yet
  session.run();
  await tick();
  assert.equal(session.skipTo(5), false);
  assert.equal(session.skipTo(2), true);
  await tick();
  assert.deepEqual(log, ['play a', 'play c']);
  session.stop();
});
