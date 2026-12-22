'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');
const { WebSocketServer, WebSocket } = require('ws');
const Rules = require('../js/rules.js');
const AI = require('../js/ai.js');
const Engine = require('../js/engine.js');

const DEFAULT_PORT = Number.parseInt(process.env.PORT, 10) || 3001;
const ROOT_DIR = path.resolve(__dirname, '..');
const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const AI_DELAYS = { fast: 350, normal: 750, slow: 1200 };
const EMOTE_COOLDOWN_MS = 1200;

const ALLOWED_ROOT_FILES = new Set([
  'index.html',
  'styles.css',
  'manifest.webmanifest',
  'sw.js',
  'favicon.svg',
]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
};

const ALLOWED_EMOTES = new Set([
  // Clean text-only quick chat (zero emojis, zero strategy/hand info)
  'Panas nih meja!',
  'Hoki doang itu!',
  'Cepetan dikit dong!',
  'Santai dulu bos',
  'GG parah!',
  'Wah parah sih',
  'Aduh apes...',
  'Tenang, masih panjang',
  'Jangan kaget ya',
  'Lama amat mikirnya',
  'Main aman terus nih',
  'Gaskeun!',
  // Dedicated emoji reactions
  '😂', '🤣', '😏', '😎', '🔥', '💀', '🤡', '😤',
  '😱', '🥶', '👏', '🙏', '☕', '⚡', '👀', '🫡',
]);

function sanitizeText(value, fallback, maxLen = 20) {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLen) : fallback;
}

function defaultBotName(seatIndex) {
  if (seatIndex === 0) return 'Bot Tim A1';
  if (seatIndex === 1) return 'Bot Lawan 1';
  if (seatIndex === 2) return 'Bot Partner';
  return 'Bot Lawan 2';
}

function createInitialRoomState() {
  const base = Engine.createInitialState({
    teams: {
      a: { name: 'Tim A', players: ['Pemain 1', 'Bot Partner'], avatar: '🐻', score: 0, matches: 0 },
      b: { name: 'Tim B', players: ['Bot Lawan 1', 'Bot Lawan 2'], avatar: '🐸', score: 0, matches: 0 },
    },
  });
  return base;
}

function isAllowedPublicPath(rel) {
  if (!rel) return false;
  if (ALLOWED_ROOT_FILES.has(rel)) return true;
  if (/^js\/[^/]+\.js$/.test(rel)) return true;
  if (/^audio\/[^/]+\.mp3$/.test(rel)) return true;
  if (/^icons\/[^/]+\.(svg|png)$/.test(rel)) return true;
  return false;
}

function isForbiddenPath(rel) {
  if (!rel) return false;
  const lower = rel.toLowerCase();
  if (lower === 'server' || lower.startsWith('server/')) return true;
  if (lower === '.git' || lower.startsWith('.git/')) return true;
  return rel.split('/').some((seg) => seg.startsWith('.') && seg.length > 1);
}

function createAppServer(options = {}) {
  const rootDir = options.rootDir ? path.resolve(options.rootDir) : ROOT_DIR;
  const disconnectGraceMs = options.disconnectGraceMs ?? 20000;
  const emptyRoomTtlMs = options.emptyRoomTtlMs ?? 10 * 60 * 1000;
  const dealGraceMs = options.dealGraceMs ?? 2100;
  const maxRooms = options.maxRooms ?? 200;
  const maxRoomsPerIpWindow = options.maxRoomsPerIpWindow ?? 20;
  const ipWindowMs = options.ipWindowMs ?? 60 * 1000;
  const maxWaitingTeams = options.maxWaitingTeams ?? 12;
  const maxJoinQueue = options.maxJoinQueue ?? 8;
  const autoPassDelayMs = options.autoPassDelayMs ?? 820;

  const rooms = new Map();
  const ipCreateLog = new Map();

  function generateRoomCode() {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      let code = '';
      for (let i = 0; i < 6; i += 1) {
        code += ROOM_CHARS[crypto.randomInt(ROOM_CHARS.length)];
      }
      if (!rooms.has(code)) return code;
    }
    return crypto.randomBytes(3).toString('hex').toUpperCase();
  }

  function getClientIp(req) {
    if (!req) return 'unknown';
    const fwd = req.headers && req.headers['x-forwarded-for'];
    if (typeof fwd === 'string' && fwd.trim()) {
      return fwd.split(',')[0].trim();
    }
    return (req.socket && req.socket.remoteAddress) || 'unknown';
  }

  function checkAndRecordIpRoomCreate(ip) {
    const now = Date.now();
    // Lazy cleanup for stale IP entries
    if (ipCreateLog.size > 500) {
      for (const [key, list] of ipCreateLog.entries()) {
        const fresh = list.filter((ts) => now - ts < ipWindowMs);
        if (fresh.length === 0) ipCreateLog.delete(key);
        else ipCreateLog.set(key, fresh);
      }
    }
    const existing = (ipCreateLog.get(ip) || []).filter((ts) => now - ts < ipWindowMs);
    if (existing.length >= maxRoomsPerIpWindow) {
      ipCreateLog.set(ip, existing);
      return false;
    }
    existing.push(now);
    ipCreateLog.set(ip, existing);
    return true;
  }

  function getBotName(room, seatIndex) {
    if (room.botNames && room.botNames[seatIndex]) return room.botNames[seatIndex];
    return defaultBotName(seatIndex);
  }

  function syncTeamNamesFromSeats(room) {
    for (let s = 0; s < 4; s += 1) {
      const teamKey = Rules.SEAT_TEAM[s];
      const pIdx = Rules.SEAT_PLAYER_INDEX[s];
      const occupant = room.seats[s];
      room.state.teams[teamKey].players[pIdx] = occupant ? occupant.name : getBotName(room, s);
    }
  }

  function seatDisplayName(room, seatIndex) {
    const teamKey = Rules.SEAT_TEAM[seatIndex];
    const pIdx = Rules.SEAT_PLAYER_INDEX[seatIndex];
    return room.state.teams[teamKey].players[pIdx];
  }

  function addHistory(room, text) {
    const time = new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date());
    room.state.history.unshift({ text, time });
    room.state.history = room.state.history.slice(0, 40);
  }

  function ensureTimerStarted(room) {
    if (!room.state.timer.running) {
      room.state.timer.running = true;
      room.state.timer.startedAt = Date.now();
    }
  }

  function pauseTimer(room) {
    if (room.state.timer.running) {
      const base = Math.max(0, Number(room.state.timer.elapsedMs) || 0);
      const delta = Number.isFinite(room.state.timer.startedAt)
        ? Math.max(0, Date.now() - room.state.timer.startedAt)
        : 0;
      room.state.timer.elapsedMs = base + delta;
      room.state.timer.running = false;
      room.state.timer.startedAt = null;
    }
  }

  function clearTurnTimers(room) {
    if (room.aiTimer) {
      clearTimeout(room.aiTimer);
      room.aiTimer = null;
    }
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
  }

  function clearRoomTimers(room) {
    clearTurnTimers(room);
    if (room.cleanupTimer) {
      clearTimeout(room.cleanupTimer);
      room.cleanupTimer = null;
    }
  }

  function findClientSeat(room, token) {
    if (!token) return -1;
    return room.seats.findIndex((s) => s && s.token === token);
  }

  function buildPublicSeats(room) {
    return room.seats.map((seat, idx) => {
      if (!seat) {
        return {
          seat: idx,
          occupied: false,
          isBot: true,
          isHost: false,
          connected: true,
          ready: false,
          name: getBotName(room, idx),
        };
      }
      return {
        seat: idx,
        occupied: true,
        isBot: false,
        isHost: seat.token === room.hostToken,
        connected: seat.connected,
        botControl: Boolean(seat.botControl),
        ready: seat.token === room.hostToken ? true : Boolean(seat.ready),
        name: seat.name,
      };
    });
  }

  function findJoinQueueIndex(room, token) {
    if (!room || !Array.isArray(room.joinQueue) || !token) return -1;
    return room.joinQueue.findIndex((q) => q.token === token);
  }

  function buildPublicJoinQueue(room) {
    if (!room || !Array.isArray(room.joinQueue)) return [];
    return room.joinQueue.map((q, idx) => ({
      position: idx + 1,
      name: q.name,
      preferredSeat: q.preferredSeat,
    }));
  }

  function findAvailableOrBotSeat(room, preferredSeat = -1) {
    const isAvailable = (s) => s === null || (!s.connected && s.botControl);
    if (Number.isInteger(preferredSeat) && preferredSeat >= 0 && preferredSeat < 4) {
      if (isAvailable(room.seats[preferredSeat])) return preferredSeat;
    }
    const emptyIdx = room.seats.findIndex((s) => s === null);
    if (emptyIdx !== -1) return emptyIdx;
    return room.seats.findIndex((s) => s && !s.connected && s.botControl);
  }

  function detachAndCloseReplacedSocket(room, oldWs, newWs) {
    if (!oldWs || oldWs === newWs) return;
    oldWs.roomCode = null;
    room.clients.delete(oldWs);
    try {
      if (oldWs.readyState === WebSocket.OPEN || oldWs.readyState === WebSocket.CONNECTING) {
        oldWs.close(4001, 'Replaced');
      }
    } catch {
      // Ignore close errors.
    }
  }

  function sendJson(ws, payload) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  function broadcastEvent(room, payload) {
    for (const client of room.clients) {
      sendJson(client, payload);
    }
  }

  function promoteHostIfNeeded(room) {
    const hostSeat = findClientSeat(room, room.hostToken);
    if (hostSeat !== -1 && room.seats[hostSeat].connected) return;
    const nextConnected = room.seats.find((s) => s && s.connected);
    if (nextConnected) {
      room.hostToken = nextConnected.token;
      return;
    }
    const anyOccupied = room.seats.find(Boolean);
    if (anyOccupied) room.hostToken = anyOccupied.token;
  }

  function promoteJoinQueue(room) {
    if (!room || !Array.isArray(room.joinQueue) || room.joinQueue.length === 0) return false;
    let promotedAny = false;
    const remaining = [];

    for (const entry of room.joinQueue) {
      if (!entry.ws || entry.ws.readyState !== WebSocket.OPEN) continue;
      const targetSeat = findAvailableOrBotSeat(room, entry.preferredSeat);
      if (targetSeat === -1) {
        remaining.push(entry);
        continue;
      }

      const prevSeatObj = room.seats[targetSeat];
      if (prevSeatObj) {
        if (prevSeatObj.disconnectTimer) clearTimeout(prevSeatObj.disconnectTimer);
        if (prevSeatObj.ws && prevSeatObj.ws !== entry.ws) {
          detachAndCloseReplacedSocket(room, prevSeatObj.ws, entry.ws);
        }
      }
      room.seats[targetSeat] = {
        token: entry.token,
        name: entry.name,
        connected: true,
        botControl: false,
        ready: false,
        disconnectTimer: null,
        lastEmoteAt: 0,
        ws: entry.ws,
      };
      promotedAny = true;
      syncTeamNamesFromSeats(room);
      promoteHostIfNeeded(room);
      sendJson(entry.ws, {
        type: 'room_joined',
        code: room.code,
        mySeat: targetSeat,
        inJoinQueue: false,
        queuePosition: 0,
        isHost: room.hostToken === entry.token,
      });
      broadcastEvent(room, {
        type: 'toast',
        message: `${entry.name} otomatis masuk meja menggantikan Bot!`,
      });
      addHistory(room, `${entry.name} masuk meja menggantikan Bot`);
    }

    room.joinQueue = remaining;
    return promotedAny;
  }

  function buildClientState(room, seatIndex) {
    const s = room.state;
    const r = s.round;
    const revealAll =
      r.phase === 'round_over' ||
      r.phase === 'set_over' ||
      r.phase === 'match_waiting_queue';
    const isStarter = seatIndex >= 0 && seatIndex === r.starterSeat;
    return {
      setTarget: s.setTarget,
      matchPointTarget: s.matchPointTarget,
      setNumber: s.setNumber,
      roundNumber: s.roundNumber,
      aiSpeed: s.aiSpeed,
      aiLevel: s.aiLevel || 'normal',
      turnTimeoutSec: s.turnTimeoutSec || 0,
      serverNow: Date.now(),
      timer: { ...s.timer },
      teams: {
        a: { ...s.teams.a, players: [...s.teams.a.players] },
        b: { ...s.teams.b, players: [...s.teams.b.players] },
      },
      waitingTeams: s.waitingTeams.map((w) => ({ ...w, players: [...w.players] })),
      joinQueue: buildPublicJoinQueue(room),
      history: [...s.history],
      round: {
        phase: r.phase,
        myHand: seatIndex >= 0 && seatIndex < 4 ? r.hands[seatIndex].map((t) => ({ ...t })) : [],
        handCounts: r.hands.map((h) => h.length),
        revealedHands: revealAll ? r.hands.map((h) => h.map((t) => ({ ...t }))) : null,
        chain: r.chain.map((node) => ({ ...node })),
        anchorIndex: r.anchorIndex,
        currentTurn: r.currentTurn,
        starterSeat: r.starterSeat,
        mandatoryBalak: r.mandatoryBalak,
        // Zero-leak: only the actual starter knows whether their opening play is restricted to a double
        mandatoryAnyBalak: isStarter ? Boolean(r.mandatoryAnyBalak) : false,
        openingSwitchUsed: Boolean(r.openingSwitchUsed),
        consecutivePasses: r.consecutivePasses,
        passedNumbers: [[], [], [], []],
        lastPlayedSeat: r.lastPlayedSeat,
        lastPlayedTileId: r.lastPlayedTileId || null,
        lastResult: r.lastResult ? { ...r.lastResult } : null,
        pendingStarterTeam: r.pendingStarterTeam,
        turnDeadline: r.turnDeadline || null,
      },
    };
  }

  function broadcastState(room) {
    const publicSeats = buildPublicSeats(room);
    for (const client of room.clients) {
      if (client.readyState !== WebSocket.OPEN) continue;
      const qIdx = findJoinQueueIndex(room, client.playerToken);
      const mySeat = qIdx !== -1 ? -1 : findClientSeat(room, client.playerToken);
      sendJson(client, {
        type: 'state_sync',
        code: room.code,
        status: room.status,
        mySeat,
        inJoinQueue: qIdx !== -1,
        queuePosition: qIdx !== -1 ? qIdx + 1 : 0,
        isHost: Boolean(client.playerToken && client.playerToken === room.hostToken),
        seats: publicSeats,
        state: buildClientState(room, mySeat),
      });
    }
  }

  function isBotControlledSeat(room, seatIndex) {
    const occupant = room.seats[seatIndex];
    if (!occupant) return true;
    if (!occupant.connected && occupant.botControl) return true;
    return false;
  }

  function teamHasConnectedHuman(room, teamKey) {
    const seats = teamKey === 'a' ? [0, 2] : [1, 3];
    return seats.some((s) => room.seats[s] && room.seats[s].connected);
  }

  function armTurnDeadline(room, extraGraceMs = 0) {
    const r = room.state.round;
    const sec = Number(room.state.turnTimeoutSec) || 0;
    if (
      room.status === 'playing' &&
      r.phase === 'playing' &&
      sec > 0 &&
      !isBotControlledSeat(room, r.currentTurn)
    ) {
      r.turnDeadline = Date.now() + sec * 1000 + Math.max(0, extraGraceMs);
    } else {
      r.turnDeadline = null;
    }
  }

  function finalizeRoundEvents(room, outcome, fxLabel) {
    const res = outcome.result;
    res.finisherName =
      Number.isInteger(res.finishingSeat) && res.finishingSeat >= 0
        ? seatDisplayName(room, res.finishingSeat)
        : null;

    // Round finished: automatically seat any players waiting in joinQueue!
    promoteJoinQueue(room);

    if (outcome.setWinner) {
      addHistory(room, `${room.state.teams[outcome.setWinner].name} memenangkan Set ${room.state.setNumber}!`);
      if (outcome.matchWinner && room.state.round.phase === 'match_waiting_queue') {
        addHistory(
          room,
          `${room.state.teams[outcome.setWinner].name} mencapai target ${room.state.matchPointTarget} match point · menunggu antrean`
        );
      }
    } else {
      res.starterTeamHasHuman = teamHasConnectedHuman(room, res.starterTeam);
    }

    broadcastEvent(room, {
      type: 'fx',
      winner: res.winner,
      points: res.points,
      label: fxLabel,
      setWin: outcome.setWin,
    });
    broadcastState(room);
  }

  function startNewSet(room, setNumber) {
    clearTurnTimers(room);
    promoteJoinQueue(room);

    const { starterSeat, mandatoryBalak } = Engine.beginSet(room.state, setNumber);
    room.status = 'playing';

    ensureTimerStarted(room);
    addHistory(
      room,
      `Set ${room.state.setNumber} dimulai · Pembuka wajib Balak ${mandatoryBalak}|${mandatoryBalak} (${seatDisplayName(room, starterSeat)})`
    );
    armTurnDeadline(room, dealGraceMs);
    broadcastState(room);
    scheduleTurnIfAI(room, dealGraceMs);
  }

  function startNextRound(room, chosenStarterSeat) {
    clearTurnTimers(room);
    promoteJoinQueue(room);

    const resolved = Engine.beginNextRound(room.state, chosenStarterSeat);
    const actualStarter = resolved.starterSeat;

    ensureTimerStarted(room);
    const actualName = seatDisplayName(room, actualStarter);
    // Zero-leak: log only who starts the round without revealing balak-shift or hand composition
    addHistory(
      room,
      `Set ${room.state.setNumber} Ronde ${room.state.roundNumber} · ${actualName} turun duluan`
    );
    armTurnDeadline(room, dealGraceMs);
    broadcastState(room);
    scheduleTurnIfAI(room, dealGraceMs);
  }

  function scheduleTurnIfAI(room, extraDelayMs = 0) {
    clearTurnTimers(room);
    if (room.status !== 'playing' || room.state.round.phase !== 'playing') return;
    const seat = room.state.round.currentTurn;
    const aiLevel = room.state.aiLevel || 'normal';

    if (isBotControlledSeat(room, seat)) {
      const delay = (AI_DELAYS[room.state.aiSpeed] || 750) + Math.max(0, extraDelayMs);
      room.aiTimer = setTimeout(() => {
        room.aiTimer = null;
        if (room.status !== 'playing' || room.state.round.phase !== 'playing') return;
        if (room.state.round.currentTurn !== seat || !isBotControlledSeat(room, seat)) return;
        const hand = room.state.round.hands[seat];
        const isEmpty = room.state.round.chain.length === 0;
        const mandatory = isEmpty ? room.state.round.mandatoryBalak : null;
        const mandatoryAny = isEmpty && Boolean(room.state.round.mandatoryAnyBalak);
        const move = AI.chooseMove(
          seat,
          hand,
          room.state.round.chain,
          mandatory,
          room.state.round.passedNumbers,
          mandatoryAny,
          aiLevel
        );
        if (!move) {
          executePass(room, seat);
        } else {
          executePlay(room, seat, move.tile.id, move.side);
        }
      }, delay);
      return;
    }

    // Auto-pass for human player when they have 0 legal moves (no manual click needed)
    const humanHand = room.state.round.hands[seat] || [];
    const isEmpty = room.state.round.chain.length === 0;
    const mandatory = isEmpty ? room.state.round.mandatoryBalak : null;
    const mandatoryAny = isEmpty && Boolean(room.state.round.mandatoryAnyBalak);
    const humanLegal = Rules.getLegalMoves(humanHand, room.state.round.chain, mandatory, mandatoryAny);
    if (humanLegal.length === 0) {
      room.state.round.turnDeadline = null;
      room.aiTimer = setTimeout(() => {
        room.aiTimer = null;
        if (room.status !== 'playing' || room.state.round.phase !== 'playing') return;
        if (room.state.round.currentTurn !== seat) return;
        executePass(room, seat);
      }, autoPassDelayMs + Math.max(0, extraDelayMs));
      return;
    }

    const timeoutSec = Number(room.state.turnTimeoutSec) || 0;
    if (timeoutSec > 0 && room.state.round.turnDeadline) {
      const waitMs = Math.max(250, room.state.round.turnDeadline - Date.now());
      room.turnTimer = setTimeout(() => {
        room.turnTimer = null;
        if (room.status !== 'playing' || room.state.round.phase !== 'playing') return;
        if (room.state.round.currentTurn !== seat) return;
        const hand = room.state.round.hands[seat];
        const emptyBoard = room.state.round.chain.length === 0;
        const reqBalak = emptyBoard ? room.state.round.mandatoryBalak : null;
        const reqAny = emptyBoard && Boolean(room.state.round.mandatoryAnyBalak);
        const move = AI.chooseMove(
          seat,
          hand,
          room.state.round.chain,
          reqBalak,
          room.state.round.passedNumbers,
          reqAny,
          aiLevel
        );
        broadcastEvent(room, {
          type: 'toast',
          message: `⏱ Waktu ${seatDisplayName(room, seat)} habis — otomatis jalan!`,
        });
        if (!move) {
          executePass(room, seat);
        } else {
          executePlay(room, seat, move.tile.id, move.side);
        }
      }, waitMs);
    }
  }

  function executePlay(room, seat, tileId, side) {
    const res = Engine.applyPlay(room.state, seat, tileId, side, {
      teamHasHumanFn: (teamKey) => teamHasConnectedHuman(room, teamKey),
    });
    if (!res.ok) return false;

    if (res.finished) {
      clearTurnTimers(room);
      const playerName = seatDisplayName(room, seat);
      const teamName = room.state.teams[res.winnerTeam].name;
      addHistory(room, `${teamName} (${playerName}) ${res.finishBonus.label} +${res.finishBonus.points} poin`);
      finalizeRoundEvents(room, res.outcome, `+${res.finishBonus.points} ${res.finishBonus.type.toUpperCase()}!`);
      return true;
    }

    armTurnDeadline(room);
    broadcastState(room);
    scheduleTurnIfAI(room);
    return true;
  }

  function executePass(room, seat, requesterWs = null) {
    const res = Engine.applyPass(room.state, seat, {
      teamHasHumanFn: (teamKey) => teamHasConnectedHuman(room, teamKey),
    });
    if (!res.ok) {
      if (requesterWs && (res.reason === 'has_legal_moves' || res.reason === 'empty_board')) {
        sendJson(requesterWs, {
          type: 'error',
          message: 'Kamu masih punya kartu yang bisa dimainkan.',
        });
      }
      return false;
    }

    if (res.deadlock) {
      clearTurnTimers(room);
      const dl = res.deadlockInfo;
      const closerName = seatDisplayName(room, dl.closerSeat);
      const leftOppName = seatDisplayName(room, dl.leftOpponentSeat);
      if (dl.winner) {
        const teamName = room.state.teams[dl.winner].name;
        const note = dl.isTie
          ? `seri ${dl.closerPips} vs ${dl.leftOpponentPips} biji, pembuat kandang kalah`
          : `${closerName} ${dl.closerPips} biji vs ${leftOppName} ${dl.leftOpponentPips} biji`;
        addHistory(room, `${teamName} menang kandang +${dl.points} poin (${note})`);
      }
      finalizeRoundEvents(room, res.outcome, '+2 KANDANG!');
      return true;
    }

    broadcastEvent(room, { type: 'toast', message: `${seatDisplayName(room, seat)} lewat!` });
    armTurnDeadline(room);
    broadcastState(room);
    scheduleTurnIfAI(room);
    return true;
  }

  function rotateQueueAfterMatch(room, winnerTeam) {
    const res = Engine.rotateQueue(room.state, winnerTeam);
    if (!res.ok) return;

    const loserSeats = res.loserTeam === 'a' ? [0, 2] : [1, 3];
    loserSeats.forEach((s) => {
      if (!room.seats[s]) {
        const pIdx = Rules.SEAT_PLAYER_INDEX[s];
        room.botNames[s] = room.state.teams[res.loserTeam].players[pIdx];
      }
    });

    addHistory(
      room,
      `${room.state.teams[winnerTeam].name} juara match! ${res.incoming.name} menggantikan ${res.outgoing.name}`
    );
    broadcastEvent(room, {
      type: 'toast',
      message: `${res.incoming.name} masuk meja menggantikan ${res.outgoing.name}!`,
    });
    startNewSet(room, room.state.setNumber + 1);
  }

  function scheduleEmptyRoomCleanup(room) {
    const anyConnected =
      room.seats.some((s) => s && s.connected) ||
      (Array.isArray(room.joinQueue) && room.joinQueue.length > 0);
    if (anyConnected) {
      if (room.cleanupTimer) {
        clearTimeout(room.cleanupTimer);
        room.cleanupTimer = null;
      }
      return;
    }
    if (!room.cleanupTimer) {
      room.cleanupTimer = setTimeout(() => {
        clearRoomTimers(room);
        for (const s of room.seats) {
          if (s && s.disconnectTimer) clearTimeout(s.disconnectTimer);
        }
        rooms.delete(room.code);
      }, emptyRoomTtlMs);
    }
  }

  function detachClientFromRoom(ws, permanentLeave) {
    const code = ws.roomCode;
    if (!code) return;
    const room = rooms.get(code);
    ws.roomCode = null;
    if (!room) return;
    room.clients.delete(ws);

    const qIdx = findJoinQueueIndex(room, ws.playerToken);
    let queueChanged = false;
    if (qIdx !== -1 && room.joinQueue[qIdx].ws === ws) {
      const [removed] = room.joinQueue.splice(qIdx, 1);
      queueChanged = true;
      if (permanentLeave && removed) {
        broadcastEvent(room, { type: 'toast', message: `${removed.name} keluar dari antrean.` });
      }
      if (!permanentLeave) {
        broadcastState(room);
        scheduleEmptyRoomCleanup(room);
        return;
      }
    } else if (qIdx !== -1) {
      // Stale socket for a client who already rejoined the queue with a new socket
      if (!permanentLeave) return;
    }

    const seatIdx = findClientSeat(room, ws.playerToken);
    let seatChanged = false;
    if (seatIdx !== -1) {
      const seat = room.seats[seatIdx];
      const isOwningSocket = !seat.ws || seat.ws === ws;
      const isQueuedOldBotSeat = permanentLeave && queueChanged && !seat.connected && seat.botControl;

      if (isOwningSocket || isQueuedOldBotSeat) {
        if (permanentLeave) {
          if (seat.disconnectTimer) clearTimeout(seat.disconnectTimer);
          room.seats[seatIdx] = null;
          seatChanged = true;
          syncTeamNamesFromSeats(room);
          broadcastEvent(room, { type: 'toast', message: `${seat.name} keluar dari room.` });
          promoteHostIfNeeded(room);
          if (room.status === 'lobby' || room.state.round.phase !== 'playing') {
            promoteJoinQueue(room);
          }
          broadcastState(room);
          if (room.status === 'playing' && room.state.round.phase === 'playing') {
            scheduleTurnIfAI(room);
          }
        } else {
          seat.connected = false;
          if (seat.ws === ws) seat.ws = null;
          seatChanged = true;
          promoteHostIfNeeded(room);
          if (seat.disconnectTimer) clearTimeout(seat.disconnectTimer);
          seat.disconnectTimer = setTimeout(() => {
            seat.disconnectTimer = null;
            if (!seat.connected) {
              seat.botControl = true;
              broadcastState(room);
              if (room.status === 'playing' && room.state.round.phase === 'playing') {
                scheduleTurnIfAI(room);
              }
            }
          }, disconnectGraceMs);
          broadcastState(room);
        }
      }
    }

    if (queueChanged && !seatChanged) {
      broadcastState(room);
    }

    scheduleEmptyRoomCleanup(room);
  }

  function handleMessage(ws, raw, req) {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      sendJson(ws, { type: 'error', message: 'Format pesan tidak valid.' });
      return;
    }
    if (!msg || typeof msg !== 'object') return;

    const type = msg.type;
    if (type === 'ping') {
      const tsNum = Number(msg.ts);
      sendJson(ws, { type: 'pong', ts: Number.isFinite(tsNum) ? tsNum : null });
      return;
    }

    if (type === 'create_room') {
      if (rooms.size >= maxRooms) {
        sendJson(ws, { type: 'error', message: 'Server penuh sementara. Coba lagi nanti.' });
        return;
      }
      const ip = ws.clientIp || getClientIp(req);
      if (!checkAndRecordIpRoomCreate(ip)) {
        sendJson(ws, { type: 'error', message: 'Terlalu sering membuat room. Tunggu sebentar.' });
        return;
      }

      detachClientFromRoom(ws, true);
      const token = sanitizeText(msg.token, `tok-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`, 64);
      const name = sanitizeText(msg.playerName, 'Host', 16);
      const code = generateRoomCode();
      const room = {
        code,
        status: 'lobby',
        hostToken: token,
        botNames: [defaultBotName(0), defaultBotName(1), defaultBotName(2), defaultBotName(3)],
        seats: [
          {
            token,
            name,
            connected: true,
            botControl: false,
            ready: false,
            disconnectTimer: null,
            lastEmoteAt: 0,
            ws,
          },
          null,
          null,
          null,
        ],
        clients: new Set([ws]),
        joinQueue: [],
        state: createInitialRoomState(),
        aiTimer: null,
        turnTimer: null,
        cleanupTimer: null,
      };
      syncTeamNamesFromSeats(room);
      rooms.set(code, room);
      ws.roomCode = code;
      ws.playerToken = token;

      sendJson(ws, { type: 'room_joined', code, mySeat: 0, isHost: true });
      broadcastState(room);
      return;
    }

    if (type === 'join_room') {
      const code = sanitizeText(msg.code, '', 10).toUpperCase();
      const room = rooms.get(code);
      if (!room) {
        sendJson(ws, { type: 'error', message: `Room ${code || '(kosong)'} tidak ditemukan.` });
        return;
      }

      const token = sanitizeText(msg.token, `tok-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`, 64);
      const name = sanitizeText(msg.playerName, 'Pemain', 16);
      if (ws.roomCode && ws.roomCode !== code) {
        detachClientFromRoom(ws, true);
      }

      const isMidRound = room.status === 'playing' && room.state.round.phase === 'playing';
      let seatIdx = findClientSeat(room, token);
      let inJoinQueue = false;
      let queuePosition = 0;

      if (seatIdx !== -1) {
        const existing = room.seats[seatIdx];
        if (isMidRound && existing.botControl) {
          if (!Array.isArray(room.joinQueue)) room.joinQueue = [];
          const existingQ = findJoinQueueIndex(room, token);
          if (existingQ !== -1) {
            if (room.joinQueue[existingQ].ws && room.joinQueue[existingQ].ws !== ws) {
              detachAndCloseReplacedSocket(room, room.joinQueue[existingQ].ws, ws);
            }
            room.joinQueue[existingQ].ws = ws;
            if (name) room.joinQueue[existingQ].name = name;
            queuePosition = existingQ + 1;
          } else {
            if (room.joinQueue.length >= maxJoinQueue) {
              sendJson(ws, { type: 'error', message: `Antrean room ${code} sedang penuh.` });
              return;
            }
            room.joinQueue.push({
              token,
              name: name || existing.name,
              preferredSeat: seatIdx,
              ws,
              joinedAt: Date.now(),
            });
            queuePosition = room.joinQueue.length;
          }
          inJoinQueue = true;
          seatIdx = -1;
          broadcastEvent(room, {
            type: 'toast',
            message: `${name || existing.name} masuk antrean — otomatis kembali bermain setelah ronde ini!`,
          });
        } else {
          if (existing.disconnectTimer) {
            clearTimeout(existing.disconnectTimer);
            existing.disconnectTimer = null;
          }
          if (existing.ws && existing.ws !== ws) {
            detachAndCloseReplacedSocket(room, existing.ws, ws);
          }
          existing.ws = ws;
          existing.connected = true;
          existing.botControl = false;
          if (name) existing.name = name;
        }
      } else if (isMidRound) {
        const hasBotSeat = findAvailableOrBotSeat(room, -1) !== -1;
        if (!Array.isArray(room.joinQueue)) room.joinQueue = [];
        const existingQ = findJoinQueueIndex(room, token);
        if (existingQ !== -1) {
          if (room.joinQueue[existingQ].ws && room.joinQueue[existingQ].ws !== ws) {
            detachAndCloseReplacedSocket(room, room.joinQueue[existingQ].ws, ws);
          }
          room.joinQueue[existingQ].ws = ws;
          room.joinQueue[existingQ].name = name;
          queuePosition = existingQ + 1;
        } else {
          if (room.joinQueue.length >= maxJoinQueue || (!hasBotSeat && room.joinQueue.length >= 4)) {
            sendJson(ws, {
              type: 'error',
              message: `Room ${code} sudah penuh (4 pemain aktif & antrean penuh).`,
            });
            return;
          }
          room.joinQueue.push({
            token,
            name,
            preferredSeat: -1,
            ws,
            joinedAt: Date.now(),
          });
          queuePosition = room.joinQueue.length;
        }
        inJoinQueue = true;
        seatIdx = -1;
        broadcastEvent(room, {
          type: 'toast',
          message: hasBotSeat
            ? `${name} masuk antrean — otomatis menggantikan Bot setelah ronde ini!`
            : `${name} masuk antrean menunggu kursi kosong.`,
        });
      } else {
        seatIdx = findAvailableOrBotSeat(room, -1);
        if (seatIdx === -1) {
          sendJson(ws, { type: 'error', message: `Room ${code} sudah penuh (4 pemain).` });
          return;
        }
        const prevSeatObj = room.seats[seatIdx];
        if (prevSeatObj) {
          if (prevSeatObj.disconnectTimer) clearTimeout(prevSeatObj.disconnectTimer);
          if (prevSeatObj.ws && prevSeatObj.ws !== ws) {
            detachAndCloseReplacedSocket(room, prevSeatObj.ws, ws);
          }
        }
        room.seats[seatIdx] = {
          token,
          name,
          connected: true,
          botControl: false,
          ready: false,
          disconnectTimer: null,
          lastEmoteAt: 0,
          ws,
        };
      }

      syncTeamNamesFromSeats(room);
      room.clients.add(ws);
      ws.roomCode = code;
      ws.playerToken = token;
      if (room.cleanupTimer) {
        clearTimeout(room.cleanupTimer);
        room.cleanupTimer = null;
      }
      promoteHostIfNeeded(room);

      sendJson(ws, {
        type: 'room_joined',
        code,
        mySeat: seatIdx,
        inJoinQueue,
        queuePosition,
        isHost: room.hostToken === token,
      });
      broadcastState(room);
      return;
    }

    const room = ws.roomCode ? rooms.get(ws.roomCode) : null;
    if (!room) {
      sendJson(ws, { type: 'error', message: 'Kamu belum bergabung ke room.' });
      return;
    }

    if (type === 'leave_room') {
      detachClientFromRoom(ws, true);
      sendJson(ws, { type: 'room_left' });
      return;
    }

    const mySeat = findClientSeat(room, ws.playerToken);
    const inQueue = findJoinQueueIndex(room, ws.playerToken) !== -1;
    if (mySeat === -1 || inQueue) return;
    const isHost = ws.playerToken === room.hostToken;

    if (type === 'pick_seat') {
      if (room.status !== 'lobby') {
        sendJson(ws, { type: 'error', message: 'Kursi hanya bisa dipilih di lobby.' });
        return;
      }
      const targetSeat = Number(msg.seat);
      if (!Number.isInteger(targetSeat) || targetSeat < 0 || targetSeat > 3) return;
      if (targetSeat === mySeat) return;
      if (room.seats[targetSeat] !== null) {
        sendJson(ws, { type: 'error', message: 'Kursi tersebut sudah ditempati.' });
        return;
      }
      room.seats[targetSeat] = room.seats[mySeat];
      room.seats[mySeat] = null;
      syncTeamNamesFromSeats(room);
      broadcastState(room);
      return;
    }

    if (type === 'toggle_ready') {
      if (room.status !== 'lobby' || isHost) return;
      const seatObj = room.seats[mySeat];
      if (!seatObj) return;
      seatObj.ready = !seatObj.ready;
      broadcastState(room);
      return;
    }

    if (type === 'kick_seat') {
      if (!isHost) {
        sendJson(ws, { type: 'error', message: 'Hanya host yang dapat mengeluarkan pemain.' });
        return;
      }
      const targetSeat = Number(msg.seat);
      if (!Number.isInteger(targetSeat) || targetSeat < 0 || targetSeat > 3) return;
      if (targetSeat === mySeat) return;
      const target = room.seats[targetSeat];
      if (!target) return;
      const canKick = room.status === 'lobby' || (!target.connected && target.botControl) || !target.connected;
      if (!canKick) {
        sendJson(ws, {
          type: 'error',
          message: 'Saat bermain hanya pemain offline/AFK yang bisa dikeluarkan.',
        });
        return;
      }
      if (target.disconnectTimer) clearTimeout(target.disconnectTimer);
      const kickedWs = target.ws;
      const kickedName = target.name;
      room.seats[targetSeat] = null;
      if (kickedWs) {
        sendJson(kickedWs, { type: 'kicked', message: 'Kamu dikeluarkan dari room oleh Host.' });
        kickedWs.roomCode = null;
        room.clients.delete(kickedWs);
        try {
          if (kickedWs.readyState === WebSocket.OPEN) kickedWs.close(4002, 'Kicked');
        } catch {
          // Ignore close errors.
        }
      }
      syncTeamNamesFromSeats(room);
      if (room.status === 'lobby' || room.state.round.phase !== 'playing') {
        promoteJoinQueue(room);
      }
      broadcastEvent(room, { type: 'toast', message: `${kickedName} dikeluarkan oleh Host.` });
      broadcastState(room);
      if (room.status === 'playing' && room.state.round.phase === 'playing') {
        scheduleTurnIfAI(room);
      }
      return;
    }

    if (type === 'transfer_host') {
      if (!isHost) {
        sendJson(ws, { type: 'error', message: 'Hanya host yang dapat memindahkan role host.' });
        return;
      }
      const targetSeat = Number(msg.seat);
      if (!Number.isInteger(targetSeat) || targetSeat < 0 || targetSeat > 3) return;
      if (targetSeat === mySeat) return;
      const target = room.seats[targetSeat];
      if (!target || !target.connected) {
        sendJson(ws, { type: 'error', message: 'Pilih pemain aktif untuk dijadikan Host.' });
        return;
      }
      room.hostToken = target.token;
      target.ready = true;
      broadcastEvent(room, { type: 'toast', message: `${target.name} sekarang menjadi Host room!` });
      broadcastState(room);
      return;
    }

    if (type === 'rename_bot') {
      if (!isHost) {
        sendJson(ws, { type: 'error', message: 'Hanya host yang dapat mengubah nama bot.' });
        return;
      }
      if (room.status !== 'lobby') {
        sendJson(ws, { type: 'error', message: 'Nama bot hanya bisa diubah di lobby.' });
        return;
      }
      const targetSeat = Number(msg.seat);
      if (!Number.isInteger(targetSeat) || targetSeat < 0 || targetSeat > 3) return;
      if (room.seats[targetSeat] !== null) return;
      room.botNames[targetSeat] = sanitizeText(msg.name, defaultBotName(targetSeat), 16);
      syncTeamNamesFromSeats(room);
      broadcastState(room);
      return;
    }

    if (type === 'update_lobby') {
      if (!isHost) {
        sendJson(ws, { type: 'error', message: 'Hanya host yang dapat mengubah pengaturan.' });
        return;
      }
      const s = room.state;
      if (typeof msg.teamAName === 'string') s.teams.a.name = sanitizeText(msg.teamAName, 'Tim A', 18);
      if (typeof msg.teamBName === 'string') s.teams.b.name = sanitizeText(msg.teamBName, 'Tim B', 18);
      if (Rules.TEAM_AVATARS.includes(msg.teamAAvatar)) s.teams.a.avatar = msg.teamAAvatar;
      if (Rules.TEAM_AVATARS.includes(msg.teamBAvatar)) s.teams.b.avatar = msg.teamBAvatar;
      if (msg.setTarget !== undefined) {
        s.setTarget = Math.max(1, Math.min(999, Number.parseInt(msg.setTarget, 10) || 10));
      }
      if (msg.matchPointTarget !== undefined) {
        const mpRaw = msg.matchPointTarget === null ? '' : String(msg.matchPointTarget).trim();
        s.matchPointTarget = mpRaw ? Math.max(1, Math.min(99, Number.parseInt(mpRaw, 10) || 1)) : null;
      }
      if (['fast', 'normal', 'slow'].includes(msg.aiSpeed)) s.aiSpeed = msg.aiSpeed;
      if (['easy', 'normal', 'pro'].includes(msg.aiLevel)) s.aiLevel = msg.aiLevel;
      if (msg.turnTimeoutSec !== undefined) {
        const parsedSec = Number.parseInt(msg.turnTimeoutSec, 10) || 0;
        s.turnTimeoutSec = [0, 15, 30].includes(parsedSec) ? parsedSec : 0;
        if (room.status === 'playing' && s.round.phase === 'playing') {
          armTurnDeadline(room);
          scheduleTurnIfAI(room);
        }
      }
      broadcastState(room);
      return;
    }

    if (type === 'start_game' || type === 'rematch') {
      if (!isHost) {
        sendJson(ws, { type: 'error', message: 'Hanya host yang bisa memulai pertandingan.' });
        return;
      }
      syncTeamNamesFromSeats(room);
      room.state.teams.a.matches = 0;
      room.state.teams.b.matches = 0;
      room.state.history = [];
      room.state.timer = { elapsedMs: 0, running: true, startedAt: Date.now() };
      startNewSet(room, 1);
      return;
    }

    if (type === 'back_to_lobby') {
      if (!isHost) return;
      clearTurnTimers(room);
      pauseTimer(room);
      room.status = 'lobby';
      room.state.round.phase = 'idle';
      room.state.round.turnDeadline = null;
      for (const s of room.seats) {
        if (s) s.ready = false;
      }
      promoteJoinQueue(room);
      syncTeamNamesFromSeats(room);
      broadcastState(room);
      return;
    }

    if (type === 'switch_starter') {
      const res = Engine.applySwitchStarter(room.state, mySeat);
      if (!res.ok) {
        if (res.reason === 'partner_no_balak') {
          // Zero-leak: notify only the starter privately
          sendJson(ws, {
            type: 'error',
            message: 'Partner tidak memegang balak — giliran wajib balak tetap padamu.',
          });
        }
        return;
      }
      addHistory(
        room,
        `${seatDisplayName(room, mySeat)} oper giliran awal ke ${seatDisplayName(room, res.partnerSeat)}`
      );
      broadcastEvent(room, {
        type: 'toast',
        message: `${seatDisplayName(room, mySeat)} oper giliran awal ke ${seatDisplayName(room, res.partnerSeat)}`,
      });
      armTurnDeadline(room);
      broadcastState(room);
      scheduleTurnIfAI(room);
      return;
    }

    if (type === 'play') {
      executePlay(room, mySeat, msg.tileId, msg.side);
      return;
    }

    if (type === 'pass') {
      executePass(room, mySeat, ws);
      return;
    }

    if (type === 'next_round') {
      const round = room.state.round;
      if (round.phase !== 'round_over' || !round.lastResult) return;
      const starterTeam = round.lastResult.starterTeam;
      const myTeam = Rules.SEAT_TEAM[mySeat];
      const hasHuman = teamHasConnectedHuman(room, starterTeam);

      if (hasHuman && myTeam !== starterTeam) {
        sendJson(ws, { type: 'error', message: 'Menunggu tim pemenang memilih pemain pembuka.' });
        return;
      }
      if (!hasHuman && !isHost) return;

      let chosenSeat = Number(msg.starterSeat);
      const validSeats = starterTeam === 'a' ? [0, 2] : [1, 3];
      if (!validSeats.includes(chosenSeat)) {
        chosenSeat = round.lastResult.aiChosenSeat ?? validSeats[0];
      }
      startNextRound(room, chosenSeat);
      return;
    }

    if (type === 'next_set') {
      if (!isHost) return;
      const round = room.state.round;
      const res = round.lastResult;
      if (!res) return;
      if (round.phase === 'set_over') {
        if (res.matchWinner && room.state.waitingTeams.length > 0) {
          rotateQueueAfterMatch(room, res.matchWinner);
        } else {
          startNewSet(room, room.state.setNumber + 1);
        }
        return;
      }
      if (round.phase === 'match_waiting_queue') {
        room.state.teams.a.matches = 0;
        room.state.teams.b.matches = 0;
        startNewSet(room, room.state.setNumber + 1);
      }
      return;
    }

    if (type === 'queue_add') {
      if (!isHost) return;
      if (room.state.waitingTeams.length >= maxWaitingTeams) {
        sendJson(ws, {
          type: 'error',
          message: `Daftar antrean tim maksimal ${maxWaitingTeams} tim.`,
        });
        return;
      }
      const name = sanitizeText(msg.name, '', 18);
      const p1 = sanitizeText(msg.p1, '', 16);
      const p2 = sanitizeText(msg.p2, '', 16);
      const avatar = Rules.TEAM_AVATARS.includes(msg.avatar) ? msg.avatar : '🦊';
      if (!name || !p1 || !p2) return;

      room.state.waitingTeams.push({ name, players: [p1, p2], avatar });
      addHistory(room, `${name} masuk ke antrean`);

      if (
        room.state.round.phase === 'match_waiting_queue' &&
        room.state.round.lastResult?.matchWinner
      ) {
        rotateQueueAfterMatch(room, room.state.round.lastResult.matchWinner);
        return;
      }
      broadcastEvent(room, { type: 'toast', message: `${name} ditambahkan ke antrean.` });
      broadcastState(room);
      return;
    }

    if (type === 'queue_remove') {
      if (!isHost) return;
      const idx = Number(msg.index);
      if (Number.isInteger(idx) && idx >= 0 && idx < room.state.waitingTeams.length) {
        room.state.waitingTeams.splice(idx, 1);
        broadcastState(room);
      }
      return;
    }

    if (type === 'timer_toggle') {
      if (!isHost) return;
      if (room.state.timer.running) pauseTimer(room);
      else ensureTimerStarted(room);
      broadcastState(room);
      return;
    }

    if (type === 'timer_reset') {
      if (!isHost) return;
      room.state.timer = { elapsedMs: 0, running: true, startedAt: Date.now() };
      broadcastState(room);
      return;
    }

    if (type === 'emote') {
      const seat = room.seats[mySeat];
      const now = Date.now();
      if (now - seat.lastEmoteAt < EMOTE_COOLDOWN_MS) return;
      const text = sanitizeText(msg.text, '', 48);
      // Zero-communication rule: only preset taunting/yapping emotes allowed
      if (!text || !ALLOWED_EMOTES.has(text)) return;
      seat.lastEmoteAt = now;
      broadcastEvent(room, {
        type: 'emote',
        seat: mySeat,
        playerName: seat.name,
        text,
      });
    }
  }

  function sendText(res, status, message, isHead = false) {
    res.writeHead(status, {
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(isHead ? undefined : message);
  }

  const server = http.createServer((req, res) => {
    const method = (req.method || 'GET').toUpperCase();
    const isHead = method === 'HEAD';

    let reqUrl;
    let decodedPath;
    try {
      reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      decodedPath = decodeURIComponent(reqUrl.pathname);
    } catch {
      sendText(res, 400, 'Bad Request', isHead);
      return;
    }

    if (reqUrl.pathname === '/health') {
      if (method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end();
        return;
      }
      if (method !== 'GET' && method !== 'HEAD') {
        sendText(res, 405, 'Method Not Allowed', isHead);
        return;
      }
      const body = JSON.stringify({ status: 'ok', rooms: rooms.size });
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(isHead ? undefined : body);
      return;
    }

    if (method !== 'GET' && method !== 'HEAD') {
      sendText(res, 405, 'Method Not Allowed', isHead);
      return;
    }

    if (decodedPath.includes('\0')) {
      sendText(res, 400, 'Bad Request', isHead);
      return;
    }

    let rawTarget = decodedPath;
    if (rawTarget === '/') rawTarget = '/index.html';
    if (rawTarget === '/favicon.ico') rawTarget = '/favicon.svg';

    const resolvedPath = path.resolve(rootDir, `.${rawTarget}`);
    const rel = path.relative(rootDir, resolvedPath).split(path.sep).join('/');

    if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || isForbiddenPath(rel)) {
      sendText(res, 403, 'Forbidden', isHead);
      return;
    }

    if (!isAllowedPublicPath(rel)) {
      sendText(res, 404, 'Not found', isHead);
      return;
    }

    fs.stat(resolvedPath, (statErr, stats) => {
      if (statErr) {
        if (rawTarget === '/favicon.svg' && decodedPath === '/favicon.ico') {
          res.writeHead(204, { 'X-Content-Type-Options': 'nosniff' });
          res.end();
          return;
        }
        sendText(res, statErr.code === 'ENOENT' ? 404 : 500, statErr.code === 'ENOENT' ? 'Not found' : 'Server error', isHead);
        return;
      }
      if (!stats.isFile()) {
        sendText(res, 404, 'Not found', isHead);
        return;
      }
      fs.readFile(resolvedPath, (err, content) => {
        if (err) {
          sendText(res, err.code === 'ENOENT' || err.code === 'EISDIR' ? 404 : 500, err.code === 'ENOENT' ? 'Not found' : 'Server error', isHead);
          return;
        }
        const ext = path.extname(resolvedPath).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': 'no-cache',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(isHead ? undefined : content);
      });
    });
  });

  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 16 * 1024,
  });

  wss.on('connection', (ws, req) => {
    ws.isAlive = true;
    ws.clientIp = getClientIp(req);
    ws.on('pong', () => {
      ws.isAlive = true;
    });
    ws.on('message', (data) => {
      handleMessage(ws, data.toString(), req);
    });
    ws.on('close', () => {
      detachClientFromRoom(ws, false);
    });
  });

  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      if (client.isAlive === false) {
        client.terminate();
        continue;
      }
      client.isAlive = false;
      client.ping();
    }
  }, 25000);

  wss.on('close', () => {
    clearInterval(heartbeat);
  });

  function close() {
    clearInterval(heartbeat);
    for (const room of rooms.values()) {
      clearRoomTimers(room);
      for (const s of room.seats) {
        if (s && s.disconnectTimer) clearTimeout(s.disconnectTimer);
      }
    }
    rooms.clear();
    for (const client of wss.clients) {
      try {
        client.terminate();
      } catch {
        // Ignore terminate errors.
      }
    }
    return new Promise((resolve) => {
      wss.close(() => {
        if (server.listening) {
          server.close(() => resolve());
        } else {
          resolve();
        }
      });
    });
  }

  if (options.port !== undefined) {
    server.listen(options.port, options.host);
  }

  return { server, wss, rooms, close };
}

if (require.main === module) {
  createAppServer({ port: DEFAULT_PORT });
  console.log(`Domino Team server listening on http://localhost:${DEFAULT_PORT} (ws path: /ws)`);
}

module.exports = { createAppServer };
