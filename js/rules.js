(function (root) {
  'use strict';

  const TEAM_AVATARS = ['🐻', '🦊', '🐼', '🐯', '🐸', '🐰', '🐱', '🐶'];
  const SEAT_TEAM = ['a', 'b', 'a', 'b'];
  const SEAT_PLAYER_INDEX = [0, 0, 1, 1];

  function getMandatoryBalak(setNumber) {
    const safeSet = Math.max(1, Number(setNumber) || 1);
    return 6 - ((safeSet - 1) % 7);
  }

  function createDeck() {
    const deck = [];
    for (let a = 0; a <= 6; a += 1) {
      for (let b = a; b <= 6; b += 1) {
        deck.push({ id: `${a}-${b}`, a, b });
      }
    }
    return deck;
  }

  function secureRandomInt(max) {
    const limit = Math.floor(Number(max));
    if (!Number.isFinite(limit) || limit <= 1) return 0;
    if (typeof require !== 'undefined') {
      try {
        const nodeCrypto = require('crypto');
        if (nodeCrypto && typeof nodeCrypto.randomInt === 'function') {
          return nodeCrypto.randomInt(limit);
        }
      } catch {
        // Fallback below if crypto require is unavailable.
      }
    }
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const range = 0x100000000;
      const threshold = range - (range % limit);
      const buf = new Uint32Array(1);
      let val;
      do {
        crypto.getRandomValues(buf);
        val = buf[0];
      } while (val >= threshold);
      return val % limit;
    }
    return Math.floor(Math.random() * limit);
  }

  function shuffleDeck(deck) {
    const copy = deck.map((tile) => ({ ...tile }));
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = secureRandomInt(i + 1);
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function sortHand(hand) {
    return [...hand].sort((x, y) => {
      const xDouble = x.a === x.b ? 1 : 0;
      const yDouble = y.a === y.b ? 1 : 0;
      if (xDouble !== yDouble) return xDouble - yDouble;
      const xSum = x.a + x.b;
      const ySum = y.a + y.b;
      if (xSum !== ySum) return xSum - ySum;
      return x.a - y.a || x.b - y.b;
    });
  }

  function dealHands() {
    const shuffled = shuffleDeck(createDeck());
    return [
      sortHand(shuffled.slice(0, 7)),
      sortHand(shuffled.slice(7, 14)),
      sortHand(shuffled.slice(14, 21)),
      sortHand(shuffled.slice(21, 28)),
    ];
  }

  function findTileHolder(hands, a, b) {
    const low = Math.min(a, b);
    const high = Math.max(a, b);
    for (let seat = 0; seat < hands.length; seat += 1) {
      if (hands[seat].some((tile) => tile.a === low && tile.b === high)) {
        return seat;
      }
    }
    return 0;
  }

  function hasAnyDouble(hand) {
    return Array.isArray(hand) && hand.some((tile) => tile.a === tile.b);
  }

  function resolveNextRoundStarter(hands, chosenStarterSeat) {
    const chosen = ((Number(chosenStarterSeat) || 0) % 4 + 4) % 4;
    const partner = (chosen + 2) % 4;
    if (hasAnyDouble(hands[chosen])) {
      return {
        starterSeat: chosen,
        mandatoryAnyBalak: true,
        shiftedFromSeat: null,
        teamHadNoDouble: false,
      };
    }
    if (hasAnyDouble(hands[partner])) {
      return {
        starterSeat: partner,
        mandatoryAnyBalak: true,
        shiftedFromSeat: chosen,
        teamHadNoDouble: false,
      };
    }
    return {
      starterSeat: chosen,
      mandatoryAnyBalak: false,
      shiftedFromSeat: null,
      teamHadNoDouble: true,
    };
  }

  function getChainEnds(chain) {
    if (!chain || chain.length === 0) return null;
    return {
      left: chain[0].leftVal,
      right: chain[chain.length - 1].rightVal,
    };
  }

  function getLegalMoves(hand, chain, mandatoryBalak, mandatoryAnyBalak = false) {
    if (!Array.isArray(hand) || hand.length === 0) return [];
    if (!chain || chain.length === 0) {
      if (mandatoryBalak !== null && mandatoryBalak !== undefined) {
        const required = hand.find((tile) => tile.a === mandatoryBalak && tile.b === mandatoryBalak);
        return required ? [{ tile: required, side: 'center' }] : [];
      }
      if (mandatoryAnyBalak) {
        const doubles = hand.filter((tile) => tile.a === tile.b);
        if (doubles.length > 0) {
          return doubles.map((tile) => ({ tile, side: 'center' }));
        }
      }
      return hand.map((tile) => ({ tile, side: 'center' }));
    }

    const { left, right } = getChainEnds(chain);
    const moves = [];
    for (const tile of hand) {
      if (tile.a === left || tile.b === left) {
        moves.push({ tile, side: 'left' });
      }
      if (tile.a === right || tile.b === right) {
        moves.push({ tile, side: 'right' });
      }
    }
    return moves;
  }

  function evaluateFinishBonus(tile, chainBeforePlay, allHands = null, finishingSeat = null) {
    if (!chainBeforePlay || chainBeforePlay.length === 0) {
      return { type: 'biasa', label: 'Menang Biasa', points: 1 };
    }
    const { left, right } = getChainEnds(chainBeforePlay);
    const isDouble = tile.a === tile.b;
    if (isDouble && left === tile.a && right === tile.a) {
      return { type: 'polo', label: 'Menang Polo', points: 3 };
    }
    if (
      !isDouble &&
      ((tile.a === left && tile.b === right) || (tile.a === right && tile.b === left))
    ) {
      let hasFollowUp = false;
      if (Array.isArray(allHands)) {
        hasFollowUp = allHands.some((otherHand, seatIdx) => {
          if (seatIdx === finishingSeat || !Array.isArray(otherHand)) return false;
          return otherHand.some(
            (other) =>
              other.a === tile.a ||
              other.b === tile.a ||
              other.a === tile.b ||
              other.b === tile.b
          );
        });
      }
      if (hasFollowUp) {
        return { type: 'ceki', cekiLocked: false, label: 'Menang Ceki Biasa', points: 1 };
      }
      return { type: 'ceki', cekiLocked: true, label: 'Menang Ceki', points: 2 };
    }
    return { type: 'biasa', label: 'Menang Biasa', points: 1 };
  }

  function placeTileOnChain(chain, anchorIndex, tile, side, playedBy) {
    const nextChain = chain.map((node) => ({ ...node }));
    const isDouble = tile.a === tile.b;

    if (nextChain.length === 0 || side === 'center') {
      return {
        chain: [
          {
            id: tile.id,
            a: tile.a,
            b: tile.b,
            leftVal: tile.a,
            rightVal: tile.b,
            isDouble,
            playedBy,
          },
        ],
        anchorIndex: 0,
      };
    }

    if (side === 'left') {
      const oldLeft = nextChain[0].leftVal;
      let leftVal;
      let rightVal;
      if (tile.b === oldLeft) {
        leftVal = tile.a;
        rightVal = tile.b;
      } else if (tile.a === oldLeft) {
        leftVal = tile.b;
        rightVal = tile.a;
      } else {
        throw new Error(`Tile ${tile.id} cannot attach to left end ${oldLeft}`);
      }
      nextChain.unshift({
        id: tile.id,
        a: tile.a,
        b: tile.b,
        leftVal,
        rightVal,
        isDouble,
        playedBy,
      });
      return { chain: nextChain, anchorIndex: anchorIndex + 1 };
    }

    const oldRight = nextChain[nextChain.length - 1].rightVal;
    let leftVal;
    let rightVal;
    if (tile.a === oldRight) {
      leftVal = tile.a;
      rightVal = tile.b;
    } else if (tile.b === oldRight) {
      leftVal = tile.b;
      rightVal = tile.a;
    } else {
      throw new Error(`Tile ${tile.id} cannot attach to right end ${oldRight}`);
    }
    nextChain.push({
      id: tile.id,
      a: tile.a,
      b: tile.b,
      leftVal,
      rightVal,
      isDouble,
      playedBy,
    });
    return { chain: nextChain, anchorIndex };
  }

  function sumHandPips(hand) {
    if (!Array.isArray(hand)) return 0;
    return hand.reduce((total, tile) => total + tile.a + tile.b, 0);
  }

  function evaluateDeadlock(hands, closerSeat = 0) {
    const safeCloser = Number.isInteger(closerSeat) ? ((closerSeat % 4) + 4) % 4 : 0;
    const leftOpponentSeat = (safeCloser + 1) % 4;
    const pips = [0, 1, 2, 3].map((seat) => sumHandPips(hands[seat]));
    const closerPips = pips[safeCloser];
    const leftOpponentPips = pips[leftOpponentSeat];

    if (closerPips < leftOpponentPips) {
      return {
        winner: SEAT_TEAM[safeCloser],
        winnerSeat: safeCloser,
        points: 2,
        type: 'kandang',
        isTie: false,
        label: 'Menang Kandang (+2)',
        closerSeat: safeCloser,
        leftOpponentSeat,
        closerPips,
        leftOpponentPips,
        pips,
      };
    }

    const isTie = closerPips === leftOpponentPips;
    return {
      winner: SEAT_TEAM[leftOpponentSeat],
      winnerSeat: leftOpponentSeat,
      points: 2,
      type: 'kandang',
      isTie,
      label: isTie
        ? 'Menang Kandang — Seri, Pembuat Kandang Kalah (+2)'
        : 'Menang Kandang (+2)',
      closerSeat: safeCloser,
      leftOpponentSeat,
      closerPips,
      leftOpponentPips,
      pips,
    };
  }

  const Rules = {
    TEAM_AVATARS,
    SEAT_TEAM,
    SEAT_PLAYER_INDEX,
    getMandatoryBalak,
    createDeck,
    secureRandomInt,
    shuffleDeck,
    sortHand,
    dealHands,
    findTileHolder,
    hasAnyDouble,
    resolveNextRoundStarter,
    getChainEnds,
    getLegalMoves,
    evaluateFinishBonus,
    placeTileOnChain,
    sumHandPips,
    evaluateDeadlock,
  };

  root.DominoApp = root.DominoApp || {};
  root.DominoApp.Rules = Rules;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Rules;
  }
})(typeof window !== 'undefined' ? window : globalThis);
