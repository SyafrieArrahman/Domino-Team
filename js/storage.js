(function (root) {
  'use strict';

  const STORAGE_KEY = 'domino-team-v2';
  const STATS_KEY = 'domino-team-stats-v1';
  const AVATARS = ['🐻', '🦊', '🐼', '🐯', '🐸', '🐰', '🐱', '🐶'];
  const VALID_AI_LEVELS = ['easy', 'normal', 'pro'];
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
      openingSwitchUsed: false,
      consecutivePasses: 0,
      passedNumbers: [[], [], [], []],
      lastPlayedSeat: null,
      lastPlayedTileId: null,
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
      aiLevel: 'normal',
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
    const lastPlayedTileId =
      typeof rawRound.lastPlayedTileId === 'string' && /^[0-6]-[0-6]$/.test(rawRound.lastPlayedTileId)
        ? rawRound.lastPlayedTileId
        : null;

    return {
      phase,
      hands,
      chain,
      anchorIndex,
      currentTurn: Number.isInteger(Number(rawRound.currentTurn)) ? Number(rawRound.currentTurn) % 4 : 0,
      starterSeat: Number.isInteger(Number(rawRound.starterSeat)) ? Number(rawRound.starterSeat) % 4 : 0,
      mandatoryBalak,
      mandatoryAnyBalak: chain.length === 0 && Boolean(rawRound.mandatoryAnyBalak),
      openingSwitchUsed: Boolean(rawRound.openingSwitchUsed),
      consecutivePasses: Math.max(0, Number(rawRound.consecutivePasses) || 0),
      passedNumbers: [0, 1, 2, 3].map((i) =>
        Array.isArray(rawRound.passedNumbers && rawRound.passedNumbers[i])
          ? rawRound.passedNumbers[i].filter((n) => Number.isInteger(n) && n >= 0 && n <= 6)
          : []
      ),
      lastPlayedSeat: Number.isInteger(Number(rawRound.lastPlayedSeat)) ? Number(rawRound.lastPlayedSeat) : null,
      lastPlayedTileId,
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
        aiLevel: VALID_AI_LEVELS.includes(saved.aiLevel) ? saved.aiLevel : 'normal',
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

  function createDefaultStats() {
    return {
      roundsPlayed: 0,
      roundsWon: 0,
      setsWon: 0,
      biasaWins: 0,
      cekiBiasaWins: 0,
      cekiLockedWins: 0,
      poloWins: 0,
      kandangWins: 0,
      currentStreak: 0,
      bestStreak: 0,
      recentResults: [],
    };
  }

  function safeInt(v) {
    const n = Number.parseInt(v, 10);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  function loadStats() {
    const fresh = createDefaultStats();
    try {
      const raw = localStorage.getItem(STATS_KEY);
      if (!raw) return fresh;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return fresh;
      return {
        roundsPlayed: safeInt(parsed.roundsPlayed),
        roundsWon: safeInt(parsed.roundsWon),
        setsWon: safeInt(parsed.setsWon),
        biasaWins: safeInt(parsed.biasaWins),
        cekiBiasaWins: safeInt(parsed.cekiBiasaWins),
        cekiLockedWins: safeInt(parsed.cekiLockedWins),
        poloWins: safeInt(parsed.poloWins),
        kandangWins: safeInt(parsed.kandangWins),
        currentStreak: safeInt(parsed.currentStreak),
        bestStreak: safeInt(parsed.bestStreak),
        recentResults: Array.isArray(parsed.recentResults)
          ? parsed.recentResults
              .filter((r) => r && typeof r === 'object')
              .slice(0, 10)
              .map((r) => ({
                mode: r.mode === 'online' ? 'online' : 'solo',
                won: Boolean(r.won),
                type: sanitizeText(String(r.type || 'biasa'), 'biasa', 16),
                points: safeInt(r.points) || 1,
                setWon: Boolean(r.setWon),
                at: Number.isFinite(Number(r.at)) ? Number(r.at) : Date.now(),
              }))
          : [],
      };
    } catch {
      return fresh;
    }
  }

  function saveStats(stats) {
    try {
      localStorage.setItem(STATS_KEY, JSON.stringify(stats));
    } catch {
      // Ignore storage errors.
    }
  }

  function recordRoundStat({ mode = 'solo', won = false, type = 'biasa', points = 1, cekiLocked = null, setWon = false } = {}) {
    const stats = loadStats();
    stats.roundsPlayed += 1;
    const kind = String(type || 'biasa').toLowerCase();
    const safePoints = safeInt(points) || 1;
    const isWin = Boolean(won);

    if (isWin) {
      stats.roundsWon += 1;
      stats.currentStreak += 1;
      if (stats.currentStreak > stats.bestStreak) {
        stats.bestStreak = stats.currentStreak;
      }
      if (kind === 'polo' || safePoints >= 3) {
        stats.poloWins += 1;
      } else if (kind === 'kandang') {
        stats.kandangWins += 1;
      } else if (kind === 'ceki') {
        if (cekiLocked === false || safePoints === 1) stats.cekiBiasaWins += 1;
        else stats.cekiLockedWins += 1;
      } else {
        stats.biasaWins += 1;
      }
      if (setWon) stats.setsWon += 1;
    } else {
      stats.currentStreak = 0;
    }

    stats.recentResults.unshift({
      mode: mode === 'online' ? 'online' : 'solo',
      won: isWin,
      type: kind,
      points: safePoints,
      setWon: Boolean(setWon && isWin),
      at: Date.now(),
    });
    stats.recentResults = stats.recentResults.slice(0, 10);

    saveStats(stats);
    return stats;
  }

  function resetStats() {
    const fresh = createDefaultStats();
    try {
      localStorage.removeItem(STATS_KEY);
    } catch {
      // Ignore storage errors.
    }
    return fresh;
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
    loadStats,
    recordRoundStat,
    resetStats,
    getElapsedMs,
    formatTimer,
    requestWakeLock,
  };
})(typeof window !== 'undefined' ? window : globalThis);
