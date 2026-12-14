(function (root) {
  'use strict';

  function getRules() {
    if (root.DominoApp && root.DominoApp.Rules) return root.DominoApp.Rules;
    if (typeof require !== 'undefined') return require('./rules.js');
    throw new Error('Rules module is not loaded');
  }

  function getResultingEnd(tile, side, chain) {
    if (!chain || chain.length === 0 || side === 'center') {
      return { endA: tile.a, endB: tile.b };
    }
    const { left, right } = getRules().getChainEnds(chain);
    if (side === 'left') {
      const newLeft = tile.b === left ? tile.a : tile.b;
      return { endA: newLeft, endB: null };
    }
    const newRight = tile.a === right ? tile.b : tile.a;
    return { endA: newRight, endB: null };
  }

  function chooseMove(seat, hand, chain, mandatoryBalak, passedNumbers, mandatoryAnyBalak = false) {
    const Rules = getRules();
    const moves = Rules.getLegalMoves(hand, chain, mandatoryBalak, mandatoryAnyBalak);
    if (moves.length === 0) return null;
    if (moves.length === 1) return moves[0];

    const partner = (seat + 2) % 4;
    const oppLeft = (seat + 1) % 4;
    const oppRight = (seat + 3) % 4;
    const safePassed = Array.isArray(passedNumbers) ? passedNumbers : [[], [], [], []];

    let bestMove = moves[0];
    let bestScore = -Infinity;

    for (const move of moves) {
      const { tile, side } = move;
      let score = 0;

      // Prioritize finishing moves (Polo > Ceki > Biasa).
      if (hand.length === 1) {
        const bonus = Rules.evaluateFinishBonus(tile, chain);
        score += 1000 * bonus.points;
      }

      const { endA, endB } = getResultingEnd(tile, side, chain);
      const remaining = hand.filter((item) => item.id !== tile.id);

      const candidates = endB !== null ? [endA, endB] : [endA];
      for (const num of candidates) {
        if (safePassed[oppLeft] && safePassed[oppLeft].includes(num)) score += 28;
        if (safePassed[oppRight] && safePassed[oppRight].includes(num)) score += 28;
        if (safePassed[partner] && safePassed[partner].includes(num)) score -= 24;

        const ownMatches = remaining.filter((item) => item.a === num || item.b === num).length;
        score += ownMatches * 8;
      }

      // Shed heavy pips and doubles early when safe.
      score += (tile.a + tile.b) * 1.4;
      if (tile.a === tile.b) score += 12;

      if (score > bestScore) {
        bestScore = score;
        bestMove = move;
      }
    }

    return bestMove;
  }

  function scoreStarterHand(hand) {
    if (!Array.isArray(hand) || hand.length === 0) return 0;
    const freq = [0, 0, 0, 0, 0, 0, 0];
    let doubles = 0;
    let totalPips = 0;
    for (const tile of hand) {
      freq[tile.a] += 1;
      if (tile.b !== tile.a) freq[tile.b] += 1;
      if (tile.a === tile.b) doubles += 1;
      totalPips += tile.a + tile.b;
    }
    const maxSuit = Math.max(...freq);
    return maxSuit * 10 + doubles * 8 + totalPips * 0.5;
  }

  function chooseTeamStarter(hands, teamKey) {
    const seats = teamKey === 'a' ? [0, 2] : [1, 3];
    const scoreFirst = scoreStarterHand(hands[seats[0]]);
    const scoreSecond = scoreStarterHand(hands[seats[1]]);
    return scoreFirst >= scoreSecond ? seats[0] : seats[1];
  }

  function chooseTeamBStarter(hands) {
    return chooseTeamStarter(hands, 'b');
  }

  const AI = {
    chooseMove,
    chooseTeamStarter,
    chooseTeamBStarter,
  };

  root.DominoApp = root.DominoApp || {};
  root.DominoApp.AI = AI;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = AI;
  }
})(typeof window !== 'undefined' ? window : globalThis);
