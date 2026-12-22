(function (root) {
  'use strict';

  function getRules() {
    if (root.DominoApp && root.DominoApp.Rules) return root.DominoApp.Rules;
    if (typeof require !== 'undefined') return require('./rules.js');
    throw new Error('Rules module is not loaded');
  }

  function getResultingEnds(tile, side, chain) {
    if (!chain || chain.length === 0 || side === 'center') {
      return { left: tile.a, right: tile.b };
    }
    const ends = getRules().getChainEnds(chain);
    if (side === 'left') {
      const newLeft = tile.b === ends.left ? tile.a : tile.b;
      return { left: newLeft, right: ends.right };
    }
    const newRight = tile.a === ends.right ? tile.b : tile.a;
    return { left: ends.left, right: newRight };
  }

  function countUnseenByPip(chain, hand) {
    const seen = new Map();
    const record = (t) => {
      if (!t) return;
      const low = Math.min(t.a, t.b);
      const high = Math.max(t.a, t.b);
      seen.set(`${low}-${high}`, [low, high]);
    };
    if (Array.isArray(chain)) chain.forEach(record);
    if (Array.isArray(hand)) hand.forEach(record);

    const pipSeen = [0, 0, 0, 0, 0, 0, 0];
    for (const [low, high] of seen.values()) {
      pipSeen[low] += 1;
      if (high !== low) pipSeen[high] += 1;
    }
    return pipSeen.map((cnt) => Math.max(0, 7 - cnt));
  }

  function hasPassed(passedList, num) {
    return Array.isArray(passedList) && passedList.includes(num);
  }

  function chooseMove(
    seat,
    hand,
    chain,
    mandatoryBalak,
    passedNumbers,
    mandatoryAnyBalak = false,
    difficulty = 'normal'
  ) {
    const Rules = getRules();
    const moves = Rules.getLegalMoves(hand, chain, mandatoryBalak, mandatoryAnyBalak);
    if (moves.length === 0) return null;
    if (moves.length === 1) return moves[0];

    const level = ['easy', 'normal', 'pro'].includes(difficulty) ? difficulty : 'normal';
    const partner = (seat + 2) % 4;
    const oppLeft = (seat + 1) % 4;
    const oppRight = (seat + 3) % 4;
    const safePassed = Array.isArray(passedNumbers) ? passedNumbers : [[], [], [], []];
    const unseen = countUnseenByPip(chain, hand);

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

      const { left: endL, right: endR } = getResultingEnds(tile, side, chain);
      const remaining = hand.filter((item) => item.id !== tile.id);
      const isTwinEnds = endL === endR;

      // Score BOTH resulting open ends against passedNumbers.
      const oppLeftPassedL = hasPassed(safePassed[oppLeft], endL);
      const oppLeftPassedR = hasPassed(safePassed[oppLeft], endR);
      if (oppLeftPassedL && oppLeftPassedR) score += 65;
      else if (oppLeftPassedL || oppLeftPassedR) score += 26;

      if (hasPassed(safePassed[oppRight], endL)) score += 14;
      if (!isTwinEnds && hasPassed(safePassed[oppRight], endR)) score += 14;

      const partnerPassedL = hasPassed(safePassed[partner], endL);
      const partnerPassedR = hasPassed(safePassed[partner], endR);
      if (partnerPassedL && partnerPassedR) score -= 50;
      else if (partnerPassedL || partnerPassedR) score -= 20;

      // Hand flexibility: count distinct remaining tiles matching either open end.
      const matchCount = remaining.filter(
        (item) => item.a === endL || item.b === endL || item.a === endR || item.b === endR
      ).length;
      score += matchCount * 9;
      if (remaining.length > 0 && matchCount === 0) {
        score -= 32;
      }

      // Shed heavy pips and doubles early when safe.
      score += (tile.a + tile.b) * 1.4;
      if (tile.a === tile.b) {
        score += 12;
        if (level === 'pro' && unseen[tile.a] <= 2) {
          score += 8;
        }
      }

      // Kandang awareness (normal and pro).
      if (level === 'normal' || level === 'pro') {
        const boardLocked =
          (isTwinEnds ? unseen[endL] === 0 : unseen[endL] === 0 && unseen[endR] === 0) &&
          matchCount === 0;
        if (boardLocked) {
          const remPips = Rules.sumHandPips(remaining);
          if (remPips <= 12) {
            score += level === 'pro' ? 85 : 50;
          } else if (remPips >= 22) {
            score -= level === 'pro' ? 110 : 65;
          }
        }

        // 2-tile finish setup lookahead (Polo & Ceki).
        if (remaining.length === 1) {
          const last = remaining[0];
          const lastIsDouble = last.a === last.b;
          if (lastIsDouble && endL === last.a && endR === last.a) {
            score += level === 'pro' ? 95 : 45;
          } else if (
            !lastIsDouble &&
            ((last.a === endL && last.b === endR) || (last.a === endR && last.b === endL))
          ) {
            score += level === 'pro' ? 60 : 30;
            if (level === 'pro' && unseen[last.a] === 0 && unseen[last.b] === 0) {
              score += 35;
            }
          }
        }
      }

      // Easy mode adds mild randomness while keeping legal, sensible play.
      if (level === 'easy') {
        const rng = typeof Rules.secureRandomInt === 'function'
          ? Rules.secureRandomInt(37)
          : Math.floor(Math.random() * 37);
        score += rng - 18;
      }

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
    return maxSuit * 10 + doubles * 8 + totalPips * 0.5 + (doubles > 0 ? 25 : 0);
  }

  function chooseTeamStarter(hands, teamKey) {
    const Rules = getRules();
    const seats = teamKey === 'a' ? [0, 2] : [1, 3];
    if (
      !Array.isArray(hands) ||
      !Array.isArray(hands[seats[0]]) ||
      !Array.isArray(hands[seats[1]]) ||
      hands[seats[0]].length === 0 ||
      hands[seats[1]].length === 0
    ) {
      const idx = typeof Rules.secureRandomInt === 'function'
        ? Rules.secureRandomInt(2)
        : Math.floor(Math.random() * 2);
      return seats[idx];
    }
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
    getResultingEnds,
    countUnseenByPip,
  };

  root.DominoApp = root.DominoApp || {};
  root.DominoApp.AI = AI;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = AI;
  }
})(typeof window !== 'undefined' ? window : globalThis);
