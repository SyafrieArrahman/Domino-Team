'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { createAppServer } = require('../server/index.js');

function rawHttpGet(port, rawPath) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, path: rawPath, method: 'GET' },
      (res) => {
        let body = '';
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => {
          resolve({ status: res.statusCode, headers: res.headers, body });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

function createWsClient(url, openSockets) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const queue = [];
    const waiters = [];

    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      const idx = waiters.findIndex((w) => w.predicate(msg));
      if (idx !== -1) {
        const [waiter] = waiters.splice(idx, 1);
        clearTimeout(waiter.timer);
        waiter.resolve(msg);
      } else {
        queue.push(msg);
      }
    });

    const client = {
      ws,
      send(payload) {
        ws.send(JSON.stringify(payload));
      },
      waitFor(predicate, timeoutMs = 2500) {
        const qIdx = queue.findIndex(predicate);
        if (qIdx !== -1) {
          return Promise.resolve(queue.splice(qIdx, 1)[0]);
        }
        return new Promise((res, rej) => {
          const timer = setTimeout(() => {
            const wIdx = waiters.indexOf(waiter);
            if (wIdx !== -1) waiters.splice(wIdx, 1);
            rej(new Error('Timed out waiting for WebSocket message'));
          }, timeoutMs);
          const waiter = { predicate, resolve: res, reject: rej, timer };
          waiters.push(waiter);
        });
      },
      close() {
        return new Promise((res) => {
          if (ws.readyState === WebSocket.CLOSED) return res();
          ws.addEventListener('close', () => res(), { once: true });
          ws.close();
        });
      },
    };

    ws.addEventListener(
      'open',
      () => {
        openSockets.add(client);
        resolve(client);
      },
      { once: true }
    );
    ws.addEventListener('error', reject, { once: true });
  });
}

test('HTTP security allowlist and malformed URI resilience', async (t) => {
  const app = createAppServer({ port: 0, host: '127.0.0.1', dealGraceMs: 0 });
  await once(app.server, 'listening');
  const { port } = app.server.address();
  t.after(async () => {
    await app.close();
  });

  const health = await rawHttpGet(port, '/health');
  assert.equal(health.status, 200);
  assert.deepEqual(JSON.parse(health.body), { status: 'ok', rooms: 0 });

  const malformed = await rawHttpGet(port, '/%E0%A4%A');
  assert.equal(malformed.status, 400);

  // Server must remain alive after malformed URI
  const healthAfter = await rawHttpGet(port, '/health');
  assert.equal(healthAfter.status, 200);

  const traversal1 = await rawHttpGet(port, '/%2Fserver/index.js');
  assert.equal(traversal1.status, 403);
  const traversal2 = await rawHttpGet(port, '/%2e%2fserver/index.js');
  assert.equal(traversal2.status, 403);
  const traversal3 = await rawHttpGet(port, '/%2F.git/config');
  assert.equal(traversal3.status, 403);

  const hiddenCfg = await rawHttpGet(port, '/render.yaml');
  assert.equal(hiddenCfg.status, 404);

  for (const okPath of ['/index.html', '/js/engine.js', '/favicon.svg']) {
    const res = await rawHttpGet(port, okPath);
    assert.equal(res.status, 200, `Expected 200 for ${okPath}`);
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
  }
});

test('WebSocket room lifecycle, host/ready controls, center play, pass guard, reconnect race, and fx.winner', async (t) => {
  const app = createAppServer({
    port: 0,
    host: '127.0.0.1',
    dealGraceMs: 0,
    autoPassDelayMs: 60,
    disconnectGraceMs: 120,
  });
  await once(app.server, 'listening');
  const { port } = app.server.address();
  const wsUrl = `ws://127.0.0.1:${port}/ws`;
  const openSockets = new Set();

  t.after(async () => {
    for (const c of openSockets) {
      await c.close();
    }
    await app.close();
  });

  const host = await createWsClient(wsUrl, openSockets);
  host.send({ type: 'create_room', playerName: 'HostA', token: 'tok-host' });
  const hostJoined = await host.waitFor((m) => m.type === 'room_joined');
  const roomCode = hostJoined.code;
  assert.equal(hostJoined.isHost, true);

  // Ping / pong RTT echo
  host.send({ type: 'ping', ts: 123456 });
  const pong = await host.waitFor((m) => m.type === 'pong');
  assert.equal(pong.ts, 123456);

  const guest = await createWsClient(wsUrl, openSockets);
  guest.send({ type: 'join_room', code: roomCode, playerName: 'GuestB', token: 'tok-guest' });
  await guest.waitFor((m) => m.type === 'room_joined');

  // Guest picks seat 2 (partner), toggles ready
  guest.send({ type: 'pick_seat', seat: 2 });
  await host.waitFor((m) => m.type === 'state_sync' && m.seats[2].occupied);
  guest.send({ type: 'toggle_ready' });
  const afterReady = await host.waitFor((m) => m.type === 'state_sync' && m.seats[2].ready === true);
  assert.equal(afterReady.seats[2].ready, true);

  // Host renames bot seat 1 and sets aiLevel: 'pro'
  host.send({ type: 'rename_bot', seat: 1, name: 'BotGalak' });
  const afterRename = await host.waitFor((m) => m.type === 'state_sync' && m.seats[1].name === 'BotGalak');
  assert.equal(afterRename.seats[1].name, 'BotGalak');

  host.send({ type: 'update_lobby', aiLevel: 'pro', aiSpeed: 'slow' });
  const afterLobby = await host.waitFor((m) => m.type === 'state_sync' && m.state.aiLevel === 'pro');
  assert.equal(afterLobby.state.aiLevel, 'pro');

  // Reconnect race: guest opens ws2 with same token before ws1 closes
  const guest2 = await createWsClient(wsUrl, openSockets);
  guest2.send({ type: 'join_room', code: roomCode, playerName: 'GuestB', token: 'tok-guest' });
  await guest2.waitFor((m) => m.type === 'room_joined');
  await guest.close();
  await new Promise((r) => setTimeout(r, 200)); // > disconnectGraceMs (120ms)

  const liveRoom = app.rooms.get(roomCode);
  assert.equal(liveRoom.seats[2].connected, true);
  assert.equal(liveRoom.seats[2].botControl, false);

  // Start game & test opening play with side: 'center' + illegal pass rejection
  host.send({ type: 'start_game' });
  await host.waitFor((m) => m.type === 'state_sync' && m.status === 'playing');

  // Deterministically make host (seat 0) the current starter with Balak 6-6 and a legal hand
  liveRoom.state.round.currentTurn = 0;
  liveRoom.state.round.starterSeat = 0;
  liveRoom.state.round.mandatoryBalak = 6;
  liveRoom.state.round.hands[0] = [
    { id: '6-6', a: 6, b: 6 },
    { id: '0-6', a: 0, b: 6 },
  ];

  // Illegal pass must return error
  host.send({ type: 'pass' });
  const passErr = await host.waitFor((m) => m.type === 'error');
  assert.match(passErr.message, /masih punya kartu/i);

  // Opening play with side 'center' succeeds
  host.send({ type: 'play', tileId: '6-6', side: 'center' });
  const afterPlay = await host.waitFor(
    (m) => m.type === 'state_sync' && m.state.round.chain.length === 1
  );
  assert.equal(afterPlay.state.round.lastPlayedTileId, '6-6');

  // Seed 1-tile finish for host to verify fx broadcast includes winner
  liveRoom.state.round.currentTurn = 0;
  liveRoom.state.round.hands[0] = [{ id: '1-6', a: 1, b: 6 }];
  host.send({ type: 'play', tileId: '1-6', side: 'right' });
  const fxMsg = await guest2.waitFor((m) => m.type === 'fx');
  assert.equal(fxMsg.winner, 'a');

  // Back to lobby, test transfer_host and kick_seat
  host.send({ type: 'back_to_lobby' });
  await host.waitFor((m) => m.type === 'state_sync' && m.status === 'lobby');

  host.send({ type: 'transfer_host', seat: 2 });
  const transferred = await guest2.waitFor((m) => m.type === 'state_sync' && m.isHost === true);
  assert.equal(transferred.isHost, true);

  guest2.send({ type: 'kick_seat', seat: 0 });
  const kickedMsg = await host.waitFor((m) => m.type === 'kicked');
  assert.match(kickedMsg.message, /dikeluarkan/i);
});
