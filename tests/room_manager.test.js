'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Rules = require('../js/rules.js');
const AI = require('../js/ai.js');
const Engine = require('../js/engine.js');
const { createRoomManager } = require('../server/room_manager.js');

function makeMockClient(ip = '203.0.113.1') {
  const sent = [];
  return {
    raw: { readyState: 1, close() { this.readyState = 3; } },
    closed: false,
    roomCode: null,
    playerToken: null,
    clientIp: ip,
    sent,
    send(payload) {
      sent.push(JSON.parse(payload));
    },
  };
}

test('RoomManager Cloudflare-compatible session lifecycle: create, join, start, play, leave', () => {
  const mgr = createRoomManager({
    Rules,
    AI,
    Engine,
    options: {
      dealGraceMs: 0,
      disconnectGraceMs: 50,
      emptyRoomTtlMs: 5000,
      isSocketOpen: (c) => Boolean(c && !c.closed && c.raw.readyState === 1),
      closeSocket: (c) => {
        c.closed = true;
        c.raw.readyState = 3;
      },
    },
  });

  try {
    const host = makeMockClient('198.51.100.10');
    const guest = makeMockClient('198.51.100.11');

    mgr.handleMessage(host, JSON.stringify({ type: 'ping', ts: 12345 }), host.clientIp);
    assert.deepEqual(host.sent.pop(), { type: 'pong', ts: 12345 });

    mgr.handleMessage(host, JSON.stringify({ type: 'create_room', playerName: 'Adink', token: 'tok-host' }), host.clientIp);
    const joined = host.sent.find((m) => m.type === 'room_joined');
    assert.ok(joined && joined.code && joined.isHost === true);

    mgr.handleMessage(guest, JSON.stringify({ type: 'join_room', code: joined.code, playerName: 'Budi', token: 'tok-guest' }), guest.clientIp);
    const guestJoined = guest.sent.find((m) => m.type === 'room_joined');
    assert.equal(guestJoined.code, joined.code);
    assert.equal(guestJoined.mySeat, 1);

    mgr.handleMessage(host, JSON.stringify({ type: 'start_game' }), host.clientIp);
    const syncs = host.sent.filter((m) => m.type === 'state_sync');
    const latest = syncs[syncs.length - 1];
    assert.equal(latest.status, 'playing');
    assert.equal(latest.state.round.phase, 'playing');
    assert.equal(latest.state.round.mandatoryBalak, 6);

    mgr.handleMessage(guest, JSON.stringify({ type: 'leave_room' }), guest.clientIp);
    assert.ok(guest.sent.some((m) => m.type === 'room_left'));
  } finally {
    mgr.destroy();
  }
});
