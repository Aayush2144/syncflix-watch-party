import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import { ServerWsMessage } from '@syncflix/shared';
import { createSyncflixServer } from '../src/app';
import { loadConfig } from '../src/config';

function waitForMessage(ws: WebSocket, predicate: (msg: ServerWsMessage) => boolean): Promise<ServerWsMessage> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for WS message')), 4000);
    const onMsg = (raw: WebSocket.RawData) => {
      const msg = JSON.parse(raw.toString()) as ServerWsMessage;
      if (predicate(msg)) {
        clearTimeout(timer);
        ws.off('message', onMsg);
        resolve(msg);
      }
    };
    ws.on('message', onMsg);
  });
}

test('two clients join same 6-digit room, sync play/seek, enforce host lock, and elect new host on disconnect', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'syncflix-test-'));
  const srv = createSyncflixServer(
    loadConfig({
      port: 0,
      host: '127.0.0.1',
      dbPath: path.join(tmpDir, 'test.db'),
      uploadDir: path.join(tmpDir, 'uploads'),
    })
  );

  await new Promise<void>((resolve) => srv.httpServer.listen(0, '127.0.0.1', () => resolve()));
  const addr = srv.httpServer.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const wsBase = `ws://127.0.0.1:${addr.port}/ws`;

  try {
    // 1. Auth two guests
    const hostAuth = (await (
      await fetch(`${baseUrl}/api/auth/guest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: 'Host User' }),
      })
    ).json()) as { token: string; user: { id: string } };

    const guestAuth = (await (
      await fetch(`${baseUrl}/api/auth/guest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: 'Guest User' }),
      })
    ).json()) as { token: string; user: { id: string } };

    // 2. Host creates a public room with online URL
    const created = (await (
      await fetch(`${baseUrl}/api/rooms`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${hostAuth.token}`,
        },
        body: JSON.stringify({
          name: 'Movie Night',
          privacy: 'public',
          musicSyncEnabled: true,
          media: {
            type: 'url',
            mediaId: 'https://example.com/movie.mp4',
            mediaUrl: 'https://example.com/movie.mp4',
            title: 'Sample Movie',
          },
        }),
      })
    ).json()) as { code: string; roomId: string };

    assert.match(created.code, /^\d{6}$/);

    // 3. Connect both via WebSocket
    const wsHost = new WebSocket(`${wsBase}?room=${created.code}&token=${encodeURIComponent(hostAuth.token)}`);
    const hostState = await waitForMessage(wsHost, (m) => m.t === 'state');
    assert.equal(hostState.t, 'state');

    const wsGuest = new WebSocket(`${wsBase}?room=${created.code}&token=${encodeURIComponent(guestAuth.token)}`);
    const guestState = await waitForMessage(wsGuest, (m) => m.t === 'state');
    assert.equal(guestState.t, 'state');
    assert.equal(guestState.hostUserId, hostAuth.user.id);

    // 4. Host seeks to 42.5s and plays -> Guest receives cmd
    const guestCmdPromise = waitForMessage(
      wsGuest,
      (m) => m.t === 'cmd' && m.payload.op === 'play'
    );
    wsHost.send(
      JSON.stringify({
        t: 'cmd',
        from: hostAuth.user.id,
        payload: { op: 'play', time: 42.5, at: Date.now() },
      })
    );
    const cmdMsg = await guestCmdPromise;
    assert.equal(cmdMsg.t, 'cmd');
    assert.equal(cmdMsg.payload.time, 42.5);

    // 5. Guest reports large drift (10s behind) -> Server sends hard correct
    const correctPromise = waitForMessage(wsGuest, (m) => m.t === 'correct');
    wsGuest.send(
      JSON.stringify({
        t: 'pos',
        from: guestAuth.user.id,
        currentTime: 30,
        status: 'playing',
        at: Date.now(),
      })
    );
    const correctMsg = await correctPromise;
    assert.equal(correctMsg.t, 'correct');
    assert.equal(correctMsg.hard, true);

    // 6. Host lock blocks guest from pausing
    const errPromise = waitForMessage(wsGuest, (m) => m.t === 'error' && m.code === 'HOST_LOCKED');
    wsGuest.send(
      JSON.stringify({
        t: 'cmd',
        from: guestAuth.user.id,
        payload: { op: 'pause', time: 43, at: Date.now() },
      })
    );
    const errMsg = await errPromise;
    assert.equal(errMsg.t, 'error');

    // 7. Host disconnects -> Guest deterministically promoted to host
    const takeoverPromise = waitForMessage(
      wsGuest,
      (m) => m.t === 'members' && m.hostUserId === guestAuth.user.id
    );
    wsHost.close();
    const membersMsg = await takeoverPromise;
    assert.equal(membersMsg.t, 'members');
    assert.equal(membersMsg.hostUserId, guestAuth.user.id);

    wsGuest.close();
  } finally {
    await srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
