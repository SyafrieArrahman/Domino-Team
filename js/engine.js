(function (root) {
  'use strict';

  function getRules() {
    if (root.DominoApp && root.DominoApp.Rules) return root.DominoApp.Rules;
    if (typeof require !== 'undefined') return require('./rules.js');
    throw new Error('Rules module is not loaded');
  }

  function getAI() {
    if (root.DominoApp && root.DominoApp.AI) return root.DominoApp.AI;
    if (typeof require !== 'undefined') return require('./ai.js');
    throw new Error('AI module is not loaded');
  }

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
      turnDeadline: null,
    };
  }

  function createInitialState(overrides = {}) {
    const base = {
      setTarget: 10,
      matchPointTarget: null,
      setNumber: 1,
      roundNumber: 1,
      aiSpeed: 'normal',
      aiLevel: 'normal',
      turnTimeoutSec: 0,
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
    return { ...base, ...overrides };
  }

  function formatHandTiles(hand) {
    if (!Array.isArray(hand) || hand.length === 0) return '-';
    return hand.map((tile) => `[${tile.a}|${tile.b}]`).join(' ');
  }

  function beginSet(state, setNumber) {
    const Rules = getRules();
    const safeSet = Math.max(1, Number(setNumber) || 1);
    const mandatoryBalak = Rules.getMandatoryBalak(safeSet);
    const hands = Rules.dealHands();
    const starterSeat = Rules.findTileHolder(hands, mandatoryBalak, mandatoryBalak);

    state.setNumber = safeSet;
    state.roundNumber = 1;
    state.teams.a.score = 0;
    state.teams.b.score = 0;
    state.round = {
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
      lastPlayedTileId: null,
      lastResult: null,
      pendingStarterTeam: null,
      turnDeadline: null,
    };

    return { starterSeat, mandatoryBalak };
  }

  function beginNextRound(state, chosenStarterSeat) {
    const Rules = getRules();
    const hands = Rules.dealHands();
    const resolved = Rules.resolveNextRoundStarter(hands, chosenStarterSeat);
    const actualStarter = resolved.starterSeat;

    state.roundNumber += 1;
    state.round = {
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
      lastPlayedTileId: null,
      lastResult: null,
      pendingStarterTeam: null,
      turnDeadline: null,
    };

    return resolved;
  }

  function applySwitchStarter(state, seat) {
    const Rules = getRules();
    const round = state && state.round;
    if (
      !round ||
      round.phase !== 'playing' ||
      round.chain.length !== 0 ||
      round.mandatoryBalak !== null ||
      round.currentTurn !== seat ||
      round.openingSwitchUsed
    ) {
      return { ok: false, reason: 'invalid_state' };
    }

    const partnerSeat = (seat + 2) % 4;
    if (round.mandatoryAnyBalak && !Rules.hasAnyDouble(round.hands[partnerSeat])) {
      return { ok: false, reason: 'partner_no_balak' };
    }

    round.currentTurn = partnerSeat;
    round.starterSeat = partnerSeat;
    round.mandatoryAnyBalak = Rules.hasAnyDouble(round.hands[partnerSeat]);
    round.openingSwitchUsed = true;
    return { ok: true, partnerSeat };
  }

  function finalizeOutcome(state, result, { teamHasHumanFn } = {}) {
    const Rules = getRules();
    const AI = getAI();
    const scoreA = state.teams.a.score;
    const scoreB = state.teams.b.score;
    const target = state.setTarget;

    const aWonSet = scoreA >= target && scoreA > scoreB;
    const bWonSet = scoreB >= target && scoreB > scoreA;
    const setWinner = aWonSet ? 'a' : bWonSet ? 'b' : null;
    let setWin = false;
    let matchWinner = null;

    if (setWinner) {
      setWin = true;
      state.teams[setWinner].matches += 1;

      if (
        state.matchPointTarget !== null &&
        state.teams[setWinner].matches >= state.matchPointTarget
      ) {
        matchWinner = setWinner;
        result.setWinner = setWinner;
        result.matchWinner = setWinner;
        state.round.phase =
          state.waitingTeams.length > 0 ? 'set_over' : 'match_waiting_queue';
      } else {
        result.setWinner = setWinner;
        state.round.phase = 'set_over';
      }
    } else {
      state.round.phase = 'round_over';
      const starterTeam = result.winner || Rules.SEAT_TEAM[state.round.starterSeat];
      state.round.pendingStarterTeam = starterTeam;
      result.starterTeam = starterTeam;
      const hasHuman =
        typeof teamHasHumanFn === 'function'
          ? Boolean(teamHasHumanFn(starterTeam))
          : starterTeam === 'a';
      result.starterTeamHasHuman = hasHuman;
      if (!hasHuman) {
        result.aiChosenSeat = AI.chooseTeamStarter(null, starterTeam);
      }
    }

    state.round.lastResult = result;
    return { setWin, setWinner, matchWinner, result };
  }

  function applyPlay(state, seat, tileId, side, opts = {}) {
    const Rules = getRules();
    const round = state && state.round;
    if (!round || round.phase !== 'playing' || round.currentTurn !== seat) {
      return { ok: false, reason: 'invalid_turn' };
    }

    const hand = round.hands[seat];
    if (!Array.isArray(hand)) return { ok: false, reason: 'invalid_hand' };
    const tileIndex = hand.findIndex((t) => t.id === tileId);
    if (tileIndex === -1) return { ok: false, reason: 'tile_not_found' };

    const tile = hand[tileIndex];
    const isEmpty = round.chain.length === 0;
    const mandatory = isEmpty ? round.mandatoryBalak : null;
    const mandatoryAny = isEmpty && Boolean(round.mandatoryAnyBalak);
    const legalMoves = Rules.getLegalMoves(hand, round.chain, mandatory, mandatoryAny);
    const matched = legalMoves.find((m) => m.tile.id === tileId && m.side === side);
    if (!matched) return { ok: false, reason: 'illegal_move' };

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
    round.lastPlayedTileId = tile.id;
    round.mandatoryBalak = null;
    round.mandatoryAnyBalak = false;

    if (hand.length === 0 && finishBonus) {
      round.turnDeadline = null;
      const winnerTeam = Rules.SEAT_TEAM[seat];
      state.teams[winnerTeam].score += finishBonus.points;
      const result = {
        winner: winnerTeam,
        points: finishBonus.points,
        type: finishBonus.type,
        cekiLocked: typeof finishBonus.cekiLocked === 'boolean' ? finishBonus.cekiLocked : null,
        label: finishBonus.label,
        finishingSeat: seat,
        deadlock: null,
      };
      const outcome = finalizeOutcome(state, result, opts);
      return {
        ok: true,
        finished: true,
        tile,
        wasEmpty: isEmpty,
        winnerTeam,
        finishBonus,
        outcome,
      };
    }

    round.currentTurn = (seat + 1) % 4;
    return {
      ok: true,
      finished: false,
      tile,
      wasEmpty: isEmpty,
    };
  }

  function applyPass(state, seat, opts = {}) {
    const Rules = getRules();
    const round = state && state.round;
    if (!round || round.phase !== 'playing' || round.currentTurn !== seat) {
      return { ok: false, reason: 'invalid_turn' };
    }
    if (!Array.isArray(round.chain) || round.chain.length === 0) {
      return { ok: false, reason: 'empty_board' };
    }
    const legalMoves = Rules.getLegalMoves(round.hands[seat], round.chain, null, false);
    if (legalMoves.length > 0) {
      return { ok: false, reason: 'has_legal_moves' };
    }

    const ends = Rules.getChainEnds(round.chain);
    if (ends) {
      const seen = new Set(round.passedNumbers[seat]);
      seen.add(ends.left);
      seen.add(ends.right);
      round.passedNumbers[seat] = Array.from(seen);
    }

    round.consecutivePasses += 1;

    if (round.consecutivePasses >= 4) {
      round.turnDeadline = null;
      const deadlock = Rules.evaluateDeadlock(round.hands, round.lastPlayedSeat);
      const deadlockInfo = {
        ...deadlock,
        closerTiles: formatHandTiles(round.hands[deadlock.closerSeat]),
        leftOpponentTiles: formatHandTiles(round.hands[deadlock.leftOpponentSeat]),
      };
      if (deadlockInfo.winner) {
        state.teams[deadlockInfo.winner].score += deadlockInfo.points;
      }
      const result = {
        winner: deadlockInfo.winner,
        points: deadlockInfo.points,
        type: deadlockInfo.type,
        cekiLocked: null,
        label: deadlockInfo.label,
        finishingSeat: deadlockInfo.winnerSeat,
        deadlock: deadlockInfo,
      };
      const outcome = finalizeOutcome(state, result, opts);
      return {
        ok: true,
        deadlock: true,
        deadlockInfo,
        outcome,
      };
    }

    round.currentTurn = (seat + 1) % 4;
    return {
      ok: true,
      deadlock: false,
    };
  }

  function rotateQueue(state, winnerTeam) {
    const loserTeam = winnerTeam === 'a' ? 'b' : 'a';
    const outgoing = state.teams[loserTeam];
    const incoming = state.waitingTeams.shift();
    if (!incoming) return { ok: false, reason: 'empty_queue' };

    state.teams[loserTeam] = {
      name: incoming.name,
      players: [...incoming.players],
      avatar: incoming.avatar || '🦊',
      score: 0,
      matches: 0,
    };
    state.teams[winnerTeam].score = 0;
    state.teams[winnerTeam].matches = 0;

    state.waitingTeams.push({
      name: outgoing.name,
      players: [...outgoing.players],
      avatar: outgoing.avatar || '🐻',
    });

    return { ok: true, incoming, outgoing, loserTeam };
  }

  const Engine = {
    createEmptyRound,
    createInitialState,
    formatHandTiles,
    beginSet,
    beginNextRound,
    applySwitchStarter,
    applyPlay,
    applyPass,
    finalizeOutcome,
    rotateQueue,
  };

  root.DominoApp = root.DominoApp || {};
  root.DominoApp.Engine = Engine;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Engine;
  }
})(typeof window !== 'undefined' ? window : globalThis);
