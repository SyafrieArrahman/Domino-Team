'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const AI = require('../js/ai.js');
const Rules = require('../js/rules.js');
const Engine = require('../js/engine.js');

const tile = (a, b) => {
  const low = Math.min(a, b);
  const high = Math.max(a, b);
  return { id: `${low}-${high}`, a: low, b: high };
};

test('AI.getResultingEnds returns both open ends after left/right/center plays', () => {
  const chain = [{ ...tile(2, 5), leftVal: 2, rightVal: 5, isDouble: false, playedBy: 0 }];
  assert.deepEqual(AI.getResultingEnds(tile(1, 2), 'left', chain), { left: 1, right: 5 });
  assert.deepEqual(AI.getResultingEnds(tile(5, 6), 'right', chain), { left: 2, right: 6 });
  assert.deepEqual(AI.getResultingEnds(tile(3, 4), 'center', []), { left: 3, right: 4 });
});

test('AI.chooseMove preserves an open end that next opponent already passed on', () => {
  const chain = [{ ...tile(1, 5), leftVal: 1, rightVal: 5, isDouble: false, playedBy: 3 }];
  const hand = [tile(1, 3), tile(3, 5), tile(0, 6)];
  const passedNumbers = [[], [1, 3], [], []]; // oppLeft (seat 1) passed on 1 and 3!

  // Playing 3-5 on right gives (1, 3) -> oppLeft passed on BOTH ends!
  // Playing 1-3 on left gives (3, 5) -> breaks the trap on 1.
  const move = AI.chooseMove(0, hand, chain, null, passedNumbers, false, 'pro');
  assert.equal(move.tile.id, '3-5');
  assert.equal(move.side, 'right');
});

test('AI.chooseMove prioritizes Polo (+3) over Biasa finish', () => {
  const chain = [{ ...tile(4, 4), leftVal: 4, rightVal: 4, isDouble: true, playedBy: 0 }];
  // Force single-tile finish check with two candidates directly via hand length 1 check
  const poloMove = AI.chooseMove(0, [tile(4, 4)], chain, null, [[], [], [], []], false, 'pro');
  assert.equal(poloMove.tile.id, '4-4');
  assert.ok(poloMove.side === 'left' || poloMove.side === 'right');

  // Setup lookahead in pro: leave 4-4 as final tile on twin ends (4, 4)
  const setupChain = [{ ...tile(4, 2), leftVal: 4, rightVal: 2, isDouble: false, playedBy: 0 }];
  const setupMove = AI.chooseMove(
    0,
    [tile(2, 4), tile(4, 4)],
    setupChain,
    null,
    [[], [], [], []],
    false,
    'pro'
  );
  // Playing 2-4 on right turns chain ends to (4, 4), setting up Polo 4-4 next turn
  assert.equal(setupMove.tile.id, '2-4');
  assert.equal(setupMove.side, 'right');
});

test('AI.chooseMove avoids locking board in pro mode when holding heavy pips', () => {
  // Chain contains 6-0, 6-2, 6-3, 6-4, 6-5, 6-6 with open ends (6, 1).
  // Together with 6-1 in hand, all seven 6s are accounted for (unseen[6] === 0).
  const chain = [
    { ...tile(6, 6), leftVal: 6, rightVal: 6, isDouble: true, playedBy: 0 },
    { ...tile(6, 0), leftVal: 6, rightVal: 0, isDouble: false, playedBy: 1 },
    { ...tile(0, 2), leftVal: 0, rightVal: 2, isDouble: false, playedBy: 2 },
    { ...tile(2, 6), leftVal: 2, rightVal: 6, isDouble: false, playedBy: 3 },
    { ...tile(6, 3), leftVal: 6, rightVal: 3, isDouble: false, playedBy: 0 },
    { ...tile(3, 6), leftVal: 3, rightVal: 6, isDouble: false, playedBy: 1 },
    { ...tile(6, 4), leftVal: 6, rightVal: 4, isDouble: false, playedBy: 2 },
    { ...tile(4, 6), leftVal: 4, rightVal: 6, isDouble: false, playedBy: 3 },
    { ...tile(6, 5), leftVal: 6, rightVal: 5, isDouble: false, playedBy: 0 },
    { ...tile(5, 1), leftVal: 5, rightVal: 1, isDouble: false, playedBy: 1 },
  ];
  // Playing 6-1 on 'right' turns ends into (6, 6) -> LOCKED with 27 pips remaining (-110 penalty).
  // Playing 6-1 on 'left' turns ends into (1, 1) -> keeps board open!
  const hand = [tile(6, 1), tile(5, 5), tile(5, 4), tile(4, 4)];
  const move = AI.chooseMove(0, hand, chain, null, [[], [], [], []], false, 'pro');
  assert.equal(move.tile.id, '1-6');
  assert.equal(move.side, 'left');
});

test('AI.chooseTeamStarter chooses fairly when one hand is empty (finished round)', () => {
  const seen = new Set();
  for (let i = 0; i < 60; i += 1) {
    const pick = AI.chooseTeamStarter([[], [tile(1, 2)], [tile(3, 4), tile(5, 5)], [tile(0, 1)]], 'a');
    assert.ok(pick === 0 || pick === 2);
    seen.add(pick);
  }
  assert.equal(seen.size, 2);
});

test('30 randomized full rounds complete cleanly across easy, normal, and pro AI levels', () => {
  const levels = ['easy', 'normal', 'pro'];
  for (let r = 0; r < 30; r += 1) {
    const level = levels[r % levels.length];
    const state = Engine.createInitialState({ aiLevel: level, setTarget: 99 });
    Engine.beginSet(state, (r % 7) + 1);
    let safety = 0;
    while (state.round.phase === 'playing' && safety < 200) {
      safety += 1;
      const seat = state.round.currentTurn;
      const hand = state.round.hands[seat];
      const isEmpty = state.round.chain.length === 0;
      const mandatory = isEmpty ? state.round.mandatoryBalak : null;
      const mandatoryAny = isEmpty && Boolean(state.round.mandatoryAnyBalak);
      const move = AI.chooseMove(seat, hand, state.round.chain, mandatory, state.round.passedNumbers, mandatoryAny, level);
      if (!move) {
        const passRes = Engine.applyPass(state, seat);
        assert.equal(passRes.ok, true, `Expected valid pass at step ${safety} (${level})`);
      } else {
        const playRes = Engine.applyPlay(state, seat, move.tile.id, move.side);
        assert.equal(playRes.ok, true, `Expected valid play ${move.tile.id}/${move.side} (${level})`);
      }
    }
    assert.ok(state.round.phase === 'round_over' || state.round.phase === 'set_over');
  }
});
