'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Rules = require('../js/rules.js');

const tile = (a, b) => {
  const low = Math.min(a, b);
  const high = Math.max(a, b);
  return { id: `${low}-${high}`, a: low, b: high };
};

test('getMandatoryBalak cycles 6 down to 0 and wraps back to 6', () => {
  assert.equal(Rules.getMandatoryBalak(1), 6);
  assert.equal(Rules.getMandatoryBalak(2), 5);
  assert.equal(Rules.getMandatoryBalak(3), 4);
  assert.equal(Rules.getMandatoryBalak(4), 3);
  assert.equal(Rules.getMandatoryBalak(5), 2);
  assert.equal(Rules.getMandatoryBalak(6), 1);
  assert.equal(Rules.getMandatoryBalak(7), 0);
  assert.equal(Rules.getMandatoryBalak(8), 6);
  assert.equal(Rules.getMandatoryBalak(0), 6);
});

test('createDeck produces 28 unique tiles and dealHands distributes all 28 evenly', () => {
  const deck = Rules.createDeck();
  assert.equal(deck.length, 28);
  const deckIds = new Set(deck.map((t) => t.id));
  assert.equal(deckIds.size, 28);

  const hands = Rules.dealHands();
  assert.equal(hands.length, 4);
  const dealtIds = new Set();
  for (const hand of hands) {
    assert.equal(hand.length, 7);
    hand.forEach((t) => dealtIds.add(t.id));
  }
  assert.equal(dealtIds.size, 28);
});

test('resolveNextRoundStarter handles direct double, partner auto-shift, and no-double fallback', () => {
  const withDouble = [tile(4, 4), tile(0, 1)];
  const withoutDouble = [tile(0, 1), tile(2, 3)];

  const direct = Rules.resolveNextRoundStarter([withDouble, [], withoutDouble, []], 0);
  assert.equal(direct.starterSeat, 0);
  assert.equal(direct.mandatoryAnyBalak, true);
  assert.equal(direct.shiftedFromSeat, null);
  assert.equal(direct.teamHadNoDouble, false);

  const shifted = Rules.resolveNextRoundStarter([withoutDouble, [], withDouble, []], 0);
  assert.equal(shifted.starterSeat, 2);
  assert.equal(shifted.mandatoryAnyBalak, true);
  assert.equal(shifted.shiftedFromSeat, 0);
  assert.equal(shifted.teamHadNoDouble, false);

  const free = Rules.resolveNextRoundStarter([withoutDouble, [], [tile(3, 5)], []], 0);
  assert.equal(free.starterSeat, 0);
  assert.equal(free.mandatoryAnyBalak, false);
  assert.equal(free.shiftedFromSeat, null);
  assert.equal(free.teamHadNoDouble, true);
});

test('getLegalMoves enforces mandatory balak, mandatory any balak, center side, and open ends', () => {
  const hand = [tile(6, 6), tile(2, 2), tile(1, 3), tile(4, 5)];

  const balak6Moves = Rules.getLegalMoves(hand, [], 6, false);
  assert.deepEqual(
    balak6Moves.map((m) => ({ id: m.tile.id, side: m.side })),
    [{ id: '6-6', side: 'center' }]
  );

  const anyDoubleMoves = Rules.getLegalMoves(hand, [], null, true);
  assert.deepEqual(
    anyDoubleMoves.map((m) => ({ id: m.tile.id, side: m.side })),
    [
      { id: '6-6', side: 'center' },
      { id: '2-2', side: 'center' },
    ]
  );

  const freeMoves = Rules.getLegalMoves(hand, [], null, false);
  assert.equal(freeMoves.length, 4);
  assert.ok(freeMoves.every((m) => m.side === 'center'));

  const chain = [{ ...tile(1, 4), leftVal: 1, rightVal: 4, isDouble: false, playedBy: 0 }];
  const chainMoves = Rules.getLegalMoves(hand, chain, null, false);
  assert.deepEqual(
    chainMoves.map((m) => ({ id: m.tile.id, side: m.side })),
    [
      { id: '1-3', side: 'left' },
      { id: '4-5', side: 'right' },
    ]
  );
});

test('evaluateFinishBonus distinguishes Biasa (+1), Ceki Biasa (+1), Ceki Locked (+2), and Polo (+3)', () => {
  const twinChain = [{ ...tile(3, 3), leftVal: 3, rightVal: 3, isDouble: true, playedBy: 0 }];
  const polo = Rules.evaluateFinishBonus(tile(3, 3), twinChain, [[], [], [], []], 0);
  assert.equal(polo.type, 'polo');
  assert.equal(polo.points, 3);

  const open25 = [{ ...tile(2, 5), leftVal: 2, rightVal: 5, isDouble: false, playedBy: 0 }];
  const cekiBiasa = Rules.evaluateFinishBonus(
    tile(2, 5),
    open25,
    [[tile(2, 5)], [tile(0, 2)], [], []],
    0
  );
  assert.equal(cekiBiasa.type, 'ceki');
  assert.equal(cekiBiasa.cekiLocked, false);
  assert.equal(cekiBiasa.points, 1);

  const cekiLocked = Rules.evaluateFinishBonus(
    tile(2, 5),
    open25,
    [[tile(2, 5)], [tile(0, 1)], [tile(3, 4)], [tile(6, 6)]],
    0
  );
  assert.equal(cekiLocked.type, 'ceki');
  assert.equal(cekiLocked.cekiLocked, true);
  assert.equal(cekiLocked.points, 2);

  const biasa = Rules.evaluateFinishBonus(tile(2, 4), open25, [[], [], [], []], 0);
  assert.equal(biasa.type, 'biasa');
  assert.equal(biasa.points, 1);
});

test('evaluateDeadlock compares closer vs left opponent 1v1 and breaks ties against closer', () => {
  const closerWins = Rules.evaluateDeadlock([[tile(0, 1)], [tile(5, 6)], [tile(6, 6)], [tile(6, 6)]], 0);
  assert.equal(closerWins.winner, 'a');
  assert.equal(closerWins.winnerSeat, 0);
  assert.equal(closerWins.points, 2);
  assert.equal(closerWins.isTie, false);

  const oppWins = Rules.evaluateDeadlock([[tile(5, 6)], [tile(0, 1)], [], []], 0);
  assert.equal(oppWins.winner, 'b');
  assert.equal(oppWins.winnerSeat, 1);
  assert.equal(oppWins.points, 2);
  assert.equal(oppWins.isTie, false);

  const tie = Rules.evaluateDeadlock([[tile(2, 3)], [tile(1, 4)], [], []], 0);
  assert.equal(tie.winner, 'b');
  assert.equal(tie.winnerSeat, 1);
  assert.equal(tie.points, 2);
  assert.equal(tie.isTie, true);
});

test('placeTileOnChain attaches center/left/right properly and rejects invalid tiles', () => {
  const step1 = Rules.placeTileOnChain([], 0, tile(3, 5), 'center', 0);
  assert.equal(step1.anchorIndex, 0);
  assert.equal(step1.chain[0].leftVal, 3);
  assert.equal(step1.chain[0].rightVal, 5);

  const step2 = Rules.placeTileOnChain(step1.chain, step1.anchorIndex, tile(1, 3), 'left', 1);
  assert.equal(step2.anchorIndex, 1);
  assert.equal(step2.chain[0].leftVal, 1);
  assert.equal(step2.chain[0].rightVal, 3);

  const step3 = Rules.placeTileOnChain(step2.chain, step2.anchorIndex, tile(4, 5), 'right', 2);
  assert.equal(step3.anchorIndex, 1);
  assert.equal(step3.chain[2].leftVal, 5);
  assert.equal(step3.chain[2].rightVal, 4);

  assert.throws(() => {
    Rules.placeTileOnChain(step3.chain, step3.anchorIndex, tile(6, 6), 'left', 3);
  });
});

test('secureRandomInt stays inside [0, max)', () => {
  for (let i = 0; i < 100; i += 1) {
    const val = Rules.secureRandomInt(7);
    assert.ok(Number.isInteger(val) && val >= 0 && val < 7);
  }
  assert.equal(Rules.secureRandomInt(1), 0);
});
