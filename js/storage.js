(function (root) {
  'use strict';

  const STORAGE_KEY = 'domino-team-v2';
  const AVATARS = ['🐻', '🦊', '🐼', '🐯', '🐸', '🐰', '🐱', '🐶'];
  let wakeLockRef = null;

  function createEmptyRound(mandatoryBalak = 6) {
    return {
      phase: 'idle',
      hands: [[], [], [], []],
      chain: [],
      anchorIndex: 0,
      currentTurn: 0,
      starterSeat: 0,
      mandatoryBalak,
      mandatoryAnyBalak: false,
      consecutivePasses: 0,
      passedNumbers: [[], [], [], []],
      lastPlayedSeat: null,
      lastResult: null,
      pendingStarterTeam: null,
    };
  }

  function createDefaultState() {
    return {
      setupComplete: false,
      setTarget: 10,
      matchPointTarget: null,
      setNumber: 1,
      roundNumber: 1,
      aiSpeed: 'normal',
      timer: {
        elapsedMs: 0,
        running: false,
        startedAt: null,
      },
      teams: {
        a: {
          name: 'Tim A',
          players: ['Kamu', 'Partner'],
          avatar: '🐻',
          score: 0,
          matches: 0,
        },
        b: {
          name: 'Tim B',
          players: ['Lawan 1', 'Lawan 2'],
          avatar: '🐸',
          score: 0,
          matches: 0,
        },
      },
      waitingTeams: [],
      history: [],
      round: createEmptyRound(6),
    };
  }

  function sanitizeText(value, fallback, maxLen = 24) {
    if (typeof value !== 'string') return fallback;
    const trimmed = value.trim();
    return trimmed ? trimmed.slice(0, maxLen) : fallback;
  }

  function sanitizeTile(tile) {
    if (!tile || typeof tile !== 'object') return null;
    const a = Number(tile.a);
    const b = Number(tile.b);
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || a > 6 || b < 0 || b > 6) {
      return null;
    }
    const low = Math.min(a, b);
    const high = Math.max(a, b);
    return { id: `${low}-${high}`, a: low, b: high };
  }

  function sanitizeChainNode(node) {
    const base = sanitizeTile(node);
    if (!base) return null;
    const leftVal = Number(node.leftVal);
    const rightVal = Number(node.rightVal);
    if (
      !Number.isInteger(leftVal) ||
      !Number.isInteger(rightVal) ||
      leftVal < 0 ||
      leftVal > 6 ||
      rightVal < 0 ||
      rightVal > 6
    ) {
      return null;
    }
    return {
      ...base,
      leftVal,
      rightVal,
      isDouble: base.a === base.b,
      playedBy: Number.isInteger(Number(node.playedBy)) ? Number(node.playedBy) : 0,
    };
  }

  function sanitizeWaitingTeams(list) {
    if (!Array.isArray(list)) return [];
    return list
      .filter((item) => item && typeof item === 'object')
      .map((item, idx) => ({
        name: sanitizeText(item.name, `Tim ${idx + 1}`),
        players: [
          sanitizeText(item.players && item.players[0], 'Pemain 1'),
          sanitizeText(item.players && item.players[1], 'Pemain 2'),
        ],
        avatar: AVATARS.includes(item.avatar) ? item.avatar : '🦊',
      }));
  }

  function sanitizeRound(rawRound, setNumber) {
    const fallbackBalak = 6 - ((Math.max(1, setNumber) - 1) % 7);
    const base = createEmptyRound(fallbackBalak);
    if (!rawRound || typeof rawRound !== 'object') return base;

    const validPhases = ['idle', 'playing', 'round_over', 'set_over', 'match_waiting_queue'];
    const phase = validPhases.includes(rawRound.phase) ? rawRound.phase : 'idle';
    const hands = [0, 1, 2, 3].map((i) =>
      Array.isArray(rawRound.hands && rawRound.hands[i])
        ? rawRound.hands[i].map(sanitizeTile).filter(Boolean)
        : []
    );
    const chain = Array.isArray(rawRound.chain)
      ? rawRound.chain.map(sanitizeChainNode).filter(Boolean)
      : [];
    const anchorIndex = Number.isInteger(Number(rawRound.anchorIndex))
      ? Math.max(0, Math.min(Math.max(0, chain.length - 1), Number(rawRound.anchorIndex)))
      : 0;
    const mandatoryBalak =
      rawRound.mandatoryBalak === null
        ? null
        : Number.isInteger(Number(rawRound.mandatoryBalak)) &&
            Number(rawRound.mandatoryBalak) >= 0 &&
            Number(rawRound.mandatoryBalak) <= 6
          ? Number(rawRound.mandatoryBalak)
          : fallbackBalak;

    return {
      phase,
      hands,
      chain,
      anchorIndex,
      currentTurn: Number.isInteger(Number(rawRound.currentTurn)) ? Number(rawRound.currentTurn) % 4 : 0,
      starterSeat: Number.isInteger(Number(rawRound.starterSeat)) ? Number(rawRound.starterSeat) % 4 : 0,
      mandatoryBalak,
      mandatoryAnyBalak: chain.length === 0 && Boolean(rawRound.mandatoryAnyBalak),
      consecutivePasses: Math.max(0, Number(rawRound.consecutivePasses) || 0),
      passedNumbers: [0, 1, 2, 3].map((i) =>
        Array.isArray(rawRound.passedNumbers && rawRound.passedNumbers[i])
          ? rawRound.passedNumbers[i].filter((n) => Number.isInteger(n) && n >= 0 && n <= 6)
          : []
      ),
      lastPlayedSeat: Number.isInteger(Number(rawRound.lastPlayedSeat)) ? Number(rawRound.lastPlayedSeat) : null,
      lastResult: rawRound.lastResult && typeof rawRound.lastResult === 'object' ? rawRound.lastResult : null,
      pendingStarterTeam:
        rawRound.pendingStarterTeam === 'a' || rawRound.pendingStarterTeam === 'b'
          ? rawRound.pendingStarterTeam
          : null,
    };
  }

  function loadState() {
    const fresh = createDefaultState();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return fresh;
      const saved = JSON.parse(raw);
      if (!saved || typeof saved !== 'object') return fresh;

      const setNumber = Math.max(1, Number.parseInt(saved.setNumber, 10) || 1);
      const setTarget = Math.max(1, Math.min(999, Number.parseInt(saved.setTarget, 10) || 10));
      const matchTargetRaw = Number.parseInt(saved.matchPointTarget, 10);
      const matchPointTarget =
        saved.matchPointTarget !== null && Number.isInteger(matchTargetRaw) && matchTargetRaw > 0
          ? Math.min(99, matchTargetRaw)
          : null;

      const teams = {};
      ['a', 'b'].forEach((key) => {
        const src = (saved.teams && saved.teams[key]) || {};
        const def = fresh.teams[key];
        teams[key] = {
          name: sanitizeText(src.name, def.name),
          players: [
            sanitizeText(src.players && src.players[0], def.players[0]),
            sanitizeText(src.players && src.players[1], def.players[1]),
          ],
          avatar: AVATARS.includes(src.avatar) ? src.avatar : def.avatar,
          score: Math.max(0, Number.parseInt(src.score, 10) || 0),
          matches: Math.max(0, Number.parseInt(src.matches, 10) || 0),
        };
      });

      const timerSrc = saved.timer && typeof saved.timer === 'object' ? saved.timer : {};
      const elapsedMs = Math.max(0, Number(timerSrc.elapsedMs) || 0);
      const running = Boolean(timerSrc.running);
      const startedAt =
        running && Number.isFinite(Number(timerSrc.startedAt)) ? Number(timerSrc.startedAt) : null;

      return {
        setupComplete: Boolean(saved.setupComplete),
        setTarget,
        matchPointTarget,
        setNumber,
        roundNumber: Math.max(1, Number.parseInt(saved.roundNumber, 10) || 1),
        aiSpeed: ['fast', 'normal', 'slow'].includes(saved.aiSpeed) ? saved.aiSpeed : 'normal',
        timer: {
          elapsedMs,
          running: running && startedAt !== null,
          startedAt,
        },
        teams,
        waitingTeams: sanitizeWaitingTeams(saved.waitingTeams),
        history: Array.isArray(saved.history) ? saved.history.slice(0, 40) : [],
        round: sanitizeRound(saved.round, setNumber),
      };
    } catch {
      return fresh;
    }
  }

  function saveState(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Safe fallback when storage quota or private mode blocks writes.
    }
  }

  function getElapsedMs(timer) {
    if (!timer) return 0;
    const base = Math.max(0, Number(timer.elapsedMs) || 0);
    if (timer.running && Number.isFinite(timer.startedAt)) {
      return base + Math.max(0, Date.now() - timer.startedAt);
    }
    return base;
  }

  function formatTimer(ms) {
    const totalSeconds = Math.max(0, Math.floor(ms / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const mm = String(minutes).padStart(2, '0');
    const ss = String(seconds).padStart(2, '0');
    if (hours > 0) {
      return `${String(hours).padStart(2, '0')}:${mm}:${ss}`;
    }
    return `${mm}:${ss}`;
  }

  async function requestWakeLock() {
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
    try {
      if (!wakeLockRef) {
        wakeLockRef = await navigator.wakeLock.request('screen');
        wakeLockRef.addEventListener('release', () => {
          wakeLockRef = null;
        });
      }
    } catch {
      // Ignore wakeLock permission errors.
    }
  }

  root.DominoApp = root.DominoApp || {};
  root.DominoApp.Storage = {
    createEmptyRound,
    createDefaultState,
    loadState,
    saveState,
    getElapsedMs,
    formatTimer,
    requestWakeLock,
  };
})(typeof window !== 'undefined' ? window : globalThis);
