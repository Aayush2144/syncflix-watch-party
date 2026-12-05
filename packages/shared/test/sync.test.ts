import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeExpectedTime,
  computeTargetTimeOnCommand,
  evaluateDrift,
  shouldCoalesceCommand,
  extractYouTubeId,
  extractGoogleDriveId,
  parseTelegramInput,
} from '../src';

test('computeExpectedTime advances when playing and stays fixed when paused', () => {
  const playing = computeExpectedTime(
    { currentTime: 10, status: 'playing', speed: 1.5, updatedAt: 1000 },
    3000
  );
  assert.equal(playing, 13);

  const paused = computeExpectedTime(
    { currentTime: 10, status: 'paused', speed: 1.5, updatedAt: 1000 },
    3000
  );
  assert.equal(paused, 10);
});

test('evaluateDrift classifies none, gentle nudge, and hard seek', () => {
  assert.equal(evaluateDrift(10.0, 10.1, 1).action, 'none');

  const behind = evaluateDrift(10.0, 10.4, 1);
  assert.equal(behind.action, 'nudge');
  assert.equal(behind.recommendedRate, 1.05);

  const ahead = evaluateDrift(10.4, 10.0, 1);
  assert.equal(ahead.action, 'nudge');
  assert.equal(ahead.recommendedRate, 0.95);

  const far = evaluateDrift(10.0, 12.0, 1);
  assert.equal(far.action, 'seek');
});

test('computeTargetTimeOnCommand compensates for transit latency on play', () => {
  const target = computeTargetTimeOnCommand({
    cmdTime: 20,
    cmdServerAt: 1000,
    clientNowMs: 1100,
    clockOffsetMs: 0,
    rttMs: 100,
    speed: 1,
    op: 'play',
  });
  // elapsed 100ms + rtt/2 50ms = 150ms -> 20.15
  assert.ok(Math.abs(target - 20.15) < 0.001);
});

test('shouldCoalesceCommand rejects older seq or timestamp', () => {
  assert.equal(
    shouldCoalesceCommand({ incomingAt: 2000, incomingSeq: 4, lastAt: 1000, lastSeq: 5 }),
    true
  );
  assert.equal(
    shouldCoalesceCommand({ incomingAt: 2000, incomingSeq: 6, lastAt: 1000, lastSeq: 5 }),
    false
  );
});

test('extractYouTubeId handles standard, short, shorts, and raw IDs', () => {
  assert.equal(extractYouTubeId('dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=12'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeId('https://youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeId('https://example.com/video.mp4'), null);
});

test('extractGoogleDriveId handles share links and raw ids', () => {
  assert.equal(
    extractGoogleDriveId('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing'),
    '1AbCdEfGhIjKlMnOpQrStUvWxYz'
  );
  assert.equal(
    extractGoogleDriveId('https://drive.google.com/open?id=1AbCdEfGhIjKlMnOpQrStUvWxYz'),
    '1AbCdEfGhIjKlMnOpQrStUvWxYz'
  );
});

test('parseTelegramInput distinguishes t.me links, direct urls, and bot file ids', () => {
  assert.equal(parseTelegramInput('https://t.me/samplechannel/42').kind, 'tme_post');
  assert.equal(parseTelegramInput('https://cdn.example.com/movie.mp4').kind, 'direct_url');
  assert.equal(parseTelegramInput('BAACAgUAAxkBAAIBZ2Xyz1234567890').kind, 'bot_file_id');
});
