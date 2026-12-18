'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const { WebSocketServer, WebSocket } = require('ws');
const Rules = require('../js/rules.js');
const AI = require('../js/ai.js');

const PORT = Number.parseInt(process.env.PORT, 10) || 3001;
const ROOT_DIR = path.resolve(__dirname, '..');
const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const AI_DELAYS = { fast: 350, normal: 750, slow: 1200 };
const DISCONNECT_GRACE_MS = 20000;
const EMPTY_ROOM_TTL_MS = 10 * 60 * 1000;
const EMOTE_COOLDOWN_MS = 1200;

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

const rooms = new Map();

function sanitizeText(value, fallback, maxLen = 20) {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLen) : fallback;
}

function generateRoomCode() {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    let code = '';
    for (let i = 0; i < 6; i += 1) {
      code += ROOM_CHARS[Math.floor(Math.random() * ROOM_CHARS.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return `${Date.now().toString(36).slice(-6).toUpperCase()}`;
}

function createInitialRoomState() {
  return {
    setTarget: 10,
    matchPointTarget: null,
    setNumber: 1,
    roundNumber: 1,
    aiSpeed: 'normal',
    turnTimeoutSec: 0,
    timer: { elapsedMs: 0, running: false, startedAt: null },
    teams: {
      a: { name: 'Tim A', players: ['Pemain 1', 'Bot Partner'], avatar: '🐻', score: 0, matches: 0 },
      b: { name: 'Tim B', players: ['Bot Lawan 1', 'Bot Lawan 2'], avatar: '🐸', score: 0, matches: 0 },
    },
    waitingTeams: [],
    history: [],
    round: {
      phase: 'idle',
      hands: [[], [], [], []],
      chain: [],
      anchorIndex: 0,
      currentTurn: 0,
      starterSeat: 0,
      mandatoryBalak: 6,
      mandatoryAnyBalak: false,
      openingSwitchUsed: false,
      consecutivePasses: 0,
      passedNumbers: [[], [], [], []],
      lastPlayedSeat: null,
      lastResult: null,
      pendingStarterTeam: null,
      turnDeadline: null,
    },
  };
}

function defaultBotName(seatIndex) {
  if (seatIndex === 0) return 'Bot Tim A1';
  if (seatIndex === 1) return 'Bot Lawan 1';
  if (seatIndex === 2) return 'Bot Partner';
  return 'Bot Lawan 2';
}

function syncTeamNamesFromSeats(room) {
  for (let s = 0; s < 4; s += 1) {
    const teamKey = Rules.SEAT_TEAM[s];
    const pIdx = Rules.SEAT_PLAYER_INDEX[s];
    const occupant = room.seats[s];
    room.state.teams[teamKey].players[pIdx] = occupant ? occupant.name : defaultBotName(s);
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

function formatHandTiles(hand) {
  if (!Array.isArray(hand) || hand.length === 0) return '-';
  return hand.map((tile) => `[${tile.a}|${tile.b}]`).join(' ');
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

function clearRoomTimers(room) {
  if (room.aiTimer) {
    clearTimeout(room.aiTimer);
    room.aiTimer = null;
  }
  if (room.turnTimer) {
    clearTimeout(room.turnTimer);
    room.turnTimer = null;
  }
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
        name: defaultBotName(idx),
      };
    }
    return {
      seat: idx,
      occupied: true,
      isBot: false,
      isHost: seat.token === room.hostToken,
      connected: seat.connected,
      botControl: Boolean(seat.botControl),
      name: seat.name,
    };
  });
}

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
  // Prefer completely empty (bot) seats first, then RTO bot-controlled seats
  const emptyIdx = room.seats.findIndex((s) => s === null);
  if (emptyIdx !== -1) return emptyIdx;
  return room.seats.findIndex((s) => s && !s.connected && s.botControl);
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
    if (prevSeatObj && prevSeatObj.disconnectTimer) {
      clearTimeout(prevSeatObj.disconnectTimer);
    }
    room.seats[targetSeat] = {
      token: entry.token,
      name: entry.name,
      connected: true,
      botControl: false,
      disconnectTimer: null,
      lastEmoteAt: 0,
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
  const revealAll = r.phase === 'round_over' || r.phase === 'set_over' || r.phase === 'match_waiting_queue';
  const isStarter = seatIndex >= 0 && seatIndex === r.starterSeat;
  return {
    setTarget: s.setTarget,
    matchPointTarget: s.matchPointTarget,
    setNumber: s.setNumber,
    roundNumber: s.roundNumber,
    aiSpeed: s.aiSpeed,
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
      lastResult: r.lastResult ? { ...r.lastResult } : null,
      pendingStarterTeam: r.pendingStarterTeam,
      turnDeadline: r.turnDeadline || null,
    },
  };
}

function sendJson(ws, payload) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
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

function broadcastEvent(room, payload) {
  for (const client of room.clients) {
    sendJson(client, payload);
  }
}

function isBotControlledSeat(room, seatIndex) {
  const occupant = room.seats[seatIndex];
  if (!occupant) return true;
  if (!occupant.connected && occupant.botControl) return true;
  return false;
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

function armTurnDeadline(room) {
  const r = room.state.round;
  const sec = Number(room.state.turnTimeoutSec) || 0;
  if (room.status === 'playing' && r.phase === 'playing' && sec > 0 && !isBotControlledSeat(room, r.currentTurn)) {
    r.turnDeadline = Date.now() + sec * 1000;
  } else {
    r.turnDeadline = null;
  }
}

function startNewSet(room, setNumber) {
  clearTurnTimers(room);
  promoteJoinQueue(room);

  const mandatoryBalak = Rules.getMandatoryBalak(setNumber);
  const hands = Rules.dealHands();
  const starterSeat = Rules.findTileHolder(hands, mandatoryBalak, mandatoryBalak);

  room.status = 'playing';
  room.state.setNumber = setNumber;
  room.state.roundNumber = 1;
  room.state.teams.a.score = 0;
  room.state.teams.b.score = 0;
  room.state.round = {
    phase: 'playing',
    hands,
    chain: [],
    anchorIndex: 0,
    currentTurn: starterSeat,
    starterSeat,
    mandatoryBalak,
    mandatoryAnyBalak: false,
    openingSwitchUsed: false,
    consecutivePasses: 0,
    passedNumbers: [[], [], [], []],
    lastPlayedSeat: null,
    lastResult: null,
    pendingStarterTeam: null,
    turnDeadline: null,
  };

  ensureTimerStarted(room);
  addHistory(
    room,
    `Set ${setNumber} dimulai · Pembuka wajib Balak ${mandatoryBalak}|${mandatoryBalak} (${seatDisplayName(room, starterSeat)})`
  );
  armTurnDeadline(room);
  broadcastState(room);
  scheduleTurnIfAI(room);
}

function startNextRound(room, chosenStarterSeat) {
  clearTurnTimers(room);
  promoteJoinQueue(room);

  const hands = Rules.dealHands();
  const resolved = Rules.resolveNextRoundStarter(hands, chosenStarterSeat);
  const actualStarter = resolved.starterSeat;

  room.state.roundNumber += 1;
  room.state.round = {
    phase: 'playing',
    hands,
    chain: [],
    anchorIndex: 0,
    currentTurn: actualStarter,
    starterSeat: actualStarter,
    mandatoryBalak: null,
    mandatoryAnyBalak: resolved.mandatoryAnyBalak,
    openingSwitchUsed: false,
    consecutivePasses: 0,
    passedNumbers: [[], [], [], []],
    lastPlayedSeat: null,
    lastResult: null,
    pendingStarterTeam: null,
    turnDeadline: null,
  };

  ensureTimerStarted(room);
  const actualName = seatDisplayName(room, actualStarter);
  // Zero-leak: log only who starts the round without revealing balak-shift or hand composition
  addHistory(
    room,
    `Set ${room.state.setNumber} Ronde ${room.state.roundNumber} · ${actualName} turun duluan`
  );
  armTurnDeadline(room);
  broadcastState(room);
  scheduleTurnIfAI(room);
}

function scheduleTurnIfAI(room) {
  clearTurnTimers(room);
  if (room.status !== 'playing' || room.state.round.phase !== 'playing') return;
  const seat = room.state.round.currentTurn;

  if (isBotControlledSeat(room, seat)) {
    const delay = AI_DELAYS[room.state.aiSpeed] || 750;
    room.aiTimer = setTimeout(() => {
      room.aiTimer = null;
      if (room.status !== 'playing' || room.state.round.phase !== 'playing') return;
      if (room.state.round.currentTurn !== seat || !isBotControlledSeat(room, seat)) return;
      const hand = room.state.round.hands[seat];
      const isEmpty = room.state.round.chain.length === 0;
      const mandatory = isEmpty ? room.state.round.mandatoryBalak : null;
      const mandatoryAny = isEmpty && Boolean(room.state.round.mandatoryAnyBalak);
      const move = AI.chooseMove(seat, hand, room.state.round.chain, mandatory, room.state.round.passedNumbers, mandatoryAny);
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
    }, 820);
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
      const isEmpty = room.state.round.chain.length === 0;
      const mandatory = isEmpty ? room.state.round.mandatoryBalak : null;
      const mandatoryAny = isEmpty && Boolean(room.state.round.mandatoryAnyBalak);
      const move = AI.chooseMove(seat, hand, room.state.round.chain, mandatory, room.state.round.passedNumbers, mandatoryAny);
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
  const round = room.state.round;
  if (round.phase !== 'playing' || round.currentTurn !== seat) return false;

  const hand = round.hands[seat];
  const tileIndex = hand.findIndex((t) => t.id === tileId);
  if (tileIndex === -1) return false;

  const tile = hand[tileIndex];
  const isEmpty = round.chain.length === 0;
  const mandatory = isEmpty ? round.mandatoryBalak : null;
  const mandatoryAny = isEmpty && Boolean(round.mandatoryAnyBalak);
  const legalMoves = Rules.getLegalMoves(hand, round.chain, mandatory, mandatoryAny);
  const matched = legalMoves.find((m) => m.tile.id === tileId && m.side === side);
  if (!matched) return false;

  const isWinningTile = hand.length === 1;
  const finishBonus = isWinningTile
    ? Rules.evaluateFinishBonus(tile, round.chain, round.hands, seat)
    : null;

  const placed = Rules.placeTileOnChain(round.chain, round.anchorIndex, tile, side, seat);
  hand.splice(tileIndex, 1);
  round.chain = placed.chain;
  round.anchorIndex = placed.anchorIndex;
  round.consecutivePasses = 0;
  round.lastPlayedSeat = seat;
  round.mandatoryBalak = null;
  round.mandatoryAnyBalak = false;

  if (hand.length === 0 && finishBonus) {
    handleRoundWin(room, Rules.SEAT_TEAM[seat], finishBonus, seat);
    return true;
  }

  round.currentTurn = (seat + 1) % 4;
  armTurnDeadline(room);
  broadcastState(room);
  scheduleTurnIfAI(room);
  return true;
}

function executePass(room, seat) {
  const round = room.state.round;
  if (round.phase !== 'playing' || round.currentTurn !== seat) return false;

  const ends = Rules.getChainEnds(round.chain);
  if (ends) {
    const seen = new Set(round.passedNumbers[seat]);
    seen.add(ends.left);
    seen.add(ends.right);
    round.passedNumbers[seat] = Array.from(seen);
  }

  round.consecutivePasses += 1;

  if (round.consecutivePasses >= 4) {
    const deadlock = Rules.evaluateDeadlock(round.hands, round.lastPlayedSeat);
    handleDeadlockResult(room, deadlock);
    return true;
  }

  broadcastEvent(room, { type: 'toast', message: `${seatDisplayName(room, seat)} lewat!` });

  round.currentTurn = (seat + 1) % 4;
  armTurnDeadline(room);
  broadcastState(room);
  scheduleTurnIfAI(room);
  return true;
}

function handleRoundWin(room, winnerTeam, bonus, finishingSeat) {
  clearTurnTimers(room);
  room.state.round.turnDeadline = null;
  room.state.teams[winnerTeam].score += bonus.points;
  const playerName = seatDisplayName(room, finishingSeat);
  const teamName = room.state.teams[winnerTeam].name;
  addHistory(room, `${teamName} (${playerName}) ${bonus.label} +${bonus.points} poin`);

  finalizeOutcome(
    room,
    {
      winner: winnerTeam,
      points: bonus.points,
      type: bonus.type,
      cekiLocked: typeof bonus.cekiLocked === 'boolean' ? bonus.cekiLocked : null,
      label: bonus.label,
      finisherName: playerName,
      deadlock: null,
    },
    `+${bonus.points} ${bonus.type.toUpperCase()}!`
  );
}

function handleDeadlockResult(room, deadlock) {
  clearTurnTimers(room);
  room.state.round.turnDeadline = null;
  const closerName = seatDisplayName(room, deadlock.closerSeat);
  const leftOppName = seatDisplayName(room, deadlock.leftOpponentSeat);
  const deadlockInfo = {
    ...deadlock,
    closerTiles: formatHandTiles(room.state.round.hands[deadlock.closerSeat]),
    leftOpponentTiles: formatHandTiles(room.state.round.hands[deadlock.leftOpponentSeat]),
  };

  if (deadlockInfo.winner) {
    room.state.teams[deadlockInfo.winner].score += deadlockInfo.points;
    const teamName = room.state.teams[deadlockInfo.winner].name;
    const note = deadlockInfo.isTie
      ? `seri ${deadlockInfo.closerPips} vs ${deadlockInfo.leftOpponentPips} biji, pembuat kandang kalah`
      : `${closerName} ${deadlockInfo.closerPips} biji vs ${leftOppName} ${deadlockInfo.leftOpponentPips} biji`;
    addHistory(room, `${teamName} menang kandang +${deadlockInfo.points} poin (${note})`);
  }

  finalizeOutcome(
    room,
    {
      winner: deadlockInfo.winner,
      points: deadlockInfo.points,
      type: deadlockInfo.type,
      cekiLocked: null,
      label: deadlockInfo.label,
      finisherName: deadlockInfo.winnerSeat !== null ? seatDisplayName(room, deadlockInfo.winnerSeat) : null,
      deadlock: deadlockInfo,
    },
    '+2 KANDANG!'
  );
}

function teamHasConnectedHuman(room, teamKey) {
  const seats = teamKey === 'a' ? [0, 2] : [1, 3];
  return seats.some((s) => room.seats[s] && room.seats[s].connected);
}

function finalizeOutcome(room, result, fxLabel) {
  const scoreA = room.state.teams.a.score;
  const scoreB = room.state.teams.b.score;
  const target = room.state.setTarget;

  const aWonSet = scoreA >= target && scoreA > scoreB;
  const bWonSet = scoreB >= target && scoreB > scoreA;
  const setWinner = aWonSet ? 'a' : bWonSet ? 'b' : null;
  let setWin = false;

  // Round finished: automatically seat any players waiting in joinQueue!
  promoteJoinQueue(room);

  if (setWinner) {
    setWin = true;
    room.state.teams[setWinner].matches += 1;
    addHistory(room, `${room.state.teams[setWinner].name} memenangkan Set ${room.state.setNumber}!`);

    if (
      room.state.matchPointTarget !== null &&
      room.state.teams[setWinner].matches >= room.state.matchPointTarget
    ) {
      if (room.state.waitingTeams.length > 0) {
        room.state.round.phase = 'set_over';
        result.setWinner = setWinner;
        result.matchWinner = setWinner;
      } else {
        room.state.round.phase = 'match_waiting_queue';
        result.setWinner = setWinner;
        result.matchWinner = setWinner;
        addHistory(
          room,
          `${room.state.teams[setWinner].name} mencapai target ${room.state.matchPointTarget} match point · menunggu antrean`
        );
      }
    } else {
      room.state.round.phase = 'set_over';
      result.setWinner = setWinner;
    }
  } else {
    room.state.round.phase = 'round_over';
    const starterTeam = result.winner || Rules.SEAT_TEAM[room.state.round.starterSeat];
    room.state.round.pendingStarterTeam = starterTeam;
    result.starterTeam = starterTeam;
    result.starterTeamHasHuman = teamHasConnectedHuman(room, starterTeam);
    if (!result.starterTeamHasHuman) {
      result.aiChosenSeat = AI.chooseTeamStarter(room.state.round.hands, starterTeam);
    }
  }

  room.state.round.lastResult = result;
  broadcastEvent(room, {
    type: 'fx',
    points: result.points,
    label: fxLabel,
    setWin,
  });
  broadcastState(room);
}

function rotateQueueAfterMatch(room, winnerTeam) {
  const loserTeam = winnerTeam === 'a' ? 'b' : 'a';
  const outgoing = room.state.teams[loserTeam];
  const incoming = room.state.waitingTeams.shift();
  if (!incoming) return;

  room.state.teams[loserTeam] = {
    name: incoming.name,
    players: [...incoming.players],
    avatar: incoming.avatar || '🦊',
    score: 0,
    matches: 0,
  };
  room.state.teams[winnerTeam].score = 0;
  room.state.teams[winnerTeam].matches = 0;

  room.state.waitingTeams.push({
    name: outgoing.name,
    players: [...outgoing.players],
    avatar: outgoing.avatar || '🐻',
  });

  addHistory(
    room,
    `${room.state.teams[winnerTeam].name} juara match! ${incoming.name} menggantikan ${outgoing.name}`
  );
  broadcastEvent(room, {
    type: 'toast',
    message: `${incoming.name} masuk meja menggantikan ${outgoing.name}!`,
  });
  startNewSet(room, room.state.setNumber + 1);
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
    }, EMPTY_ROOM_TTL_MS);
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
  if (qIdx !== -1) {
    const [removed] = room.joinQueue.splice(qIdx, 1);
    if (permanentLeave && removed) {
      broadcastEvent(room, { type: 'toast', message: `${removed.name} keluar dari antrean.` });
    }
    broadcastState(room);
    scheduleEmptyRoomCleanup(room);
    return;
  }

  const seatIdx = findClientSeat(room, ws.playerToken);
  if (seatIdx !== -1) {
    const seat = room.seats[seatIdx];
    if (permanentLeave) {
      if (seat.disconnectTimer) clearTimeout(seat.disconnectTimer);
      room.seats[seatIdx] = null;
      syncTeamNamesFromSeats(room);
      broadcastEvent(room, { type: 'toast', message: `${seat.name} keluar dari room.` });
      promoteHostIfNeeded(room);
      broadcastState(room);
      if (room.status === 'playing') scheduleTurnIfAI(room);
    } else {
      seat.connected = false;
      promoteHostIfNeeded(room);
      if (seat.disconnectTimer) clearTimeout(seat.disconnectTimer);
      seat.disconnectTimer = setTimeout(() => {
        seat.disconnectTimer = null;
        if (!seat.connected) {
          seat.botControl = true;
          broadcastState(room);
          if (room.status === 'playing') scheduleTurnIfAI(room);
        }
      }, DISCONNECT_GRACE_MS);
      broadcastState(room);
    }
  }

  scheduleEmptyRoomCleanup(room);
}

function handleMessage(ws, raw) {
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
    sendJson(ws, { type: 'pong' });
    return;
  }

  if (type === 'create_room') {
    detachClientFromRoom(ws, true);
    const token = sanitizeText(msg.token, `tok-${Date.now()}-${Math.random()}`, 64);
    const name = sanitizeText(msg.playerName, 'Host', 16);
    const code = generateRoomCode();
    const room = {
      code,
      status: 'lobby',
      hostToken: token,
      seats: [
        { token, name, connected: true, botControl: false, disconnectTimer: null, lastEmoteAt: 0 },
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

    const token = sanitizeText(msg.token, `tok-${Date.now()}-${Math.random()}`, 64);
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
        // Player RTO'd and Bot already took over this round -> queue to auto-reclaim seat next round
        if (!Array.isArray(room.joinQueue)) room.joinQueue = [];
        const existingQ = findJoinQueueIndex(room, token);
        if (existingQ !== -1) {
          room.joinQueue[existingQ].ws = ws;
          if (name) room.joinQueue[existingQ].name = name;
          queuePosition = existingQ + 1;
        } else {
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
        existing.connected = true;
        existing.botControl = false;
        if (name) existing.name = name;
      }
    } else if (isMidRound) {
      // Mid-round new player joining: place in auto-join queue so they replace a Bot right after round ends
      const hasBotSeat = findAvailableOrBotSeat(room, -1) !== -1;
      if (!Array.isArray(room.joinQueue)) room.joinQueue = [];
      if (!hasBotSeat && room.joinQueue.length >= 4) {
        sendJson(ws, { type: 'error', message: `Room ${code} sudah penuh (4 pemain aktif & antrean penuh).` });
        return;
      }
      const existingQ = findJoinQueueIndex(room, token);
      if (existingQ !== -1) {
        room.joinQueue[existingQ].ws = ws;
        room.joinQueue[existingQ].name = name;
        queuePosition = existingQ + 1;
      } else {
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
      if (prevSeatObj && prevSeatObj.disconnectTimer) clearTimeout(prevSeatObj.disconnectTimer);
      room.seats[seatIdx] = {
        token,
        name,
        connected: true,
        botControl: false,
        disconnectTimer: null,
        lastEmoteAt: 0,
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

  if (type === 'start_game') {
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
    promoteJoinQueue(room);
    syncTeamNamesFromSeats(room);
    broadcastState(room);
    return;
  }

  if (type === 'switch_starter') {
    const r = room.state.round;
    if (
      room.status !== 'playing' ||
      r.phase !== 'playing' ||
      r.chain.length !== 0 ||
      r.mandatoryBalak !== null ||
      r.currentTurn !== mySeat ||
      r.openingSwitchUsed
    ) {
      return;
    }
    const partnerSeat = (mySeat + 2) % 4;
    r.currentTurn = partnerSeat;
    r.starterSeat = partnerSeat;
    r.mandatoryAnyBalak = Rules.hasAnyDouble(r.hands[partnerSeat]);
    r.openingSwitchUsed = true;
    addHistory(room, `${seatDisplayName(room, mySeat)} oper giliran awal ke ${seatDisplayName(room, partnerSeat)}`);
    broadcastEvent(room, {
      type: 'toast',
      message: `${seatDisplayName(room, mySeat)} oper giliran awal ke ${seatDisplayName(room, partnerSeat)}`,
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
    executePass(room, mySeat);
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
      chosenSeat = round.lastResult.aiChosenSeat || validSeats[0];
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
    const name = sanitizeText(msg.name, '', 18);
    const p1 = sanitizeText(msg.p1, '', 16);
    const p2 = sanitizeText(msg.p2, '', 16);
    const avatar = Rules.TEAM_AVATARS.includes(msg.avatar) ? msg.avatar : '🦊';
    if (!name || !p1 || !p2) return;

    room.state.waitingTeams.push({ name, players: [p1, p2], avatar });
    addHistory(room, `${name} masuk ke antrean`);

    if (room.state.round.phase === 'match_waiting_queue' && room.state.round.lastResult?.matchWinner) {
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

const server = http.createServer((req, res) => {
  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (reqUrl.pathname === '/health') {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify({ status: 'ok', rooms: rooms.size }));
    return;
  }

  let relPath = decodeURIComponent(reqUrl.pathname);
  if (relPath === '/') relPath = '/index.html';
  if (relPath.startsWith('/server/') || relPath === '/server' || relPath.startsWith('/.git')) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  const resolvedPath = path.resolve(ROOT_DIR, `.${relPath}`);
  if (!resolvedPath.startsWith(ROOT_DIR)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  fs.readFile(resolvedPath, (err, content) => {
    if (err) {
      res.writeHead(err.code === 'ENOENT' ? 404 : 500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(err.code === 'ENOENT' ? 'Not found' : 'Server error');
      return;
    }
    const ext = path.extname(resolvedPath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(content);
  });
});

const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => {
    ws.isAlive = true;
  });
  ws.on('message', (data) => {
    handleMessage(ws, data.toString());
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

server.listen(PORT, () => {
  console.log(`Domino Team server listening on http://localhost:${PORT} (ws path: /ws)`);
});
