'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Rules = require('../js/rules.js');
const Engine = require('../js/engine.js');

const tile = (a, b) => {
  const low = Math.min(a, b);
  const high = Math.max(a, b);
  return { id: `${low}-${high}`, a: low, b: high };
};

test('Engine.beginSet resets scores and assigns starter holding mandatory balak', () => {
  const state = Engine.createInitialState();
  state.teams.a.score = 7;
  state.teams.b.score = 4;

  const { starterSeat, mandatoryBalak } = Engine.beginSet(state, 2);
  assert.equal(mandatoryBalak, 5);
  assert.equal(state.setNumber, 2);
  assert.equal(state.roundNumber, 1);
  assert.equal(state.teams.a.score, 0);
  assert.equal(state.teams.b.score, 0);
  assert.equal(state.round.currentTurn, starterSeat);
  assert.equal(
    state.round.hands[starterSeat].some((t) => t.a === 5 && t.b === 5),
    true
  );
});

test('Engine.applyPlay accepts center on empty board, rejects left, and tracks lastPlayedTileId accurately', () => {
  const state = Engine.createInitialState();
  state.round.phase = 'playing';
  state.round.currentTurn = 0;
  state.round.starterSeat = 0;
  state.round.mandatoryBalak = null;
  state.round.hands = [
    [tile(2, 4), tile(1, 2), tile(0, 4)],
    [tile(6, 6)],
    [tile(5, 5)],
    [tile(3, 3)],
  ];

  // Empty board rejects 'left'
  const badOpen = Engine.applyPlay(state, 0, '2-4', 'left');
  assert.equal(badOpen.ok, false);
  assert.equal(badOpen.reason, 'illegal_move');

  // Empty board accepts 'center'
  const okOpen = Engine.applyPlay(state, 0, '2-4', 'center');
  assert.equal(okOpen.ok, true);
  assert.equal(state.round.lastPlayedTileId, '2-4');

  // Simulate seat 0 playing right then left later
  state.round.currentTurn = 0;
  const playRight = Engine.applyPlay(state, 0, '0-4', 'right');
  assert.equal(playRight.ok, true);
  assert.equal(state.round.lastPlayedTileId, '0-4');

  state.round.currentTurn = 0;
  const playLeft = Engine.applyPlay(state, 0, '1-2', 'left');
  assert.equal(playLeft.ok, true);
  assert.equal(playLeft.finished, true);
  assert.equal(state.round.lastPlayedTileId, '1-2');
});

test('Engine.applyPass rejects empty board and legal-move turns, and deadlocks on 4th pass', () => {
  const state = Engine.createInitialState();
  state.round.phase = 'playing';
  state.round.currentTurn = 0;
  state.round.mandatoryBalak = null;
  state.round.hands = [[tile(0, 1)], [tile(2, 3)], [tile(4, 5)], [tile(5, 6)]];

  const emptyPass = Engine.applyPass(state, 0);
  assert.equal(emptyPass.ok, false);
  assert.equal(emptyPass.reason, 'empty_board');

  state.round.chain = [{ ...tile(0, 6), leftVal: 0, rightVal: 6, isDouble: false, playedBy: 3 }];
  state.round.lastPlayedSeat = 3;

  // Seat 0 holds 0-1 which matches left end 0 -> must reject pass
  const illegalPass = Engine.applyPass(state, 0);
  assert.equal(illegalPass.ok, false);
  assert.equal(illegalPass.reason, 'has_legal_moves');

  // Replace seat 0 hand with unplayable tile so all 4 pass
  state.round.hands[0] = [tile(1, 2)];
  state.round.hands[3] = [tile(4, 4)];
  for (let i = 0; i < 3; i += 1) {
    const p = Engine.applyPass(state, i);
    assert.equal(p.ok, true);
    assert.equal(p.deadlock, false);
  }
  const fourth = Engine.applyPass(state, 3);
  assert.equal(fourth.ok, true);
  assert.equal(fourth.deadlock, true);
  assert.equal(fourth.deadlockInfo.closerSeat, 3);
  assert.equal(fourth.deadlockInfo.leftOpponentSeat, 0);
  assert.equal(fourth.deadlockInfo.winnerSeat, 0);
  assert.equal(state.teams.a.score, 2);
});

test('Engine.applySwitchStarter prevents bypassing mandatoryAnyBalak and blocks double switching', () => {
  const state = Engine.createInitialState();
  state.round.phase = 'playing';
  state.round.chain = [];
  state.round.mandatoryBalak = null;
  state.round.currentTurn = 2;
  state.round.starterSeat = 2;
  state.round.mandatoryAnyBalak = true;
  state.round.openingSwitchUsed = false;
  state.round.hands = [
    [tile(0, 1), tile(2, 3)], // partner seat 0 has NO double
    [tile(1, 1)],
    [tile(5, 5), tile(4, 6)], // starter seat 2 has double
    [tile(2, 2)],
  ];

  // Must reject switching to partner with no double when mandatoryAnyBalak is true
  const blocked = Engine.applySwitchStarter(state, 2);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'partner_no_balak');
  assert.equal(state.round.currentTurn, 2);
  assert.equal(state.round.openingSwitchUsed, false);

  // Give partner a double -> switch succeeds and keeps mandatoryAnyBalak true
  state.round.hands[0] = [tile(0, 0), tile(2, 3)];
  const switched = Engine.applySwitchStarter(state, 2);
  assert.equal(switched.ok, true);
  assert.equal(switched.partnerSeat, 0);
  assert.equal(state.round.currentTurn, 0);
  assert.equal(state.round.mandatoryAnyBalak, true);
  assert.equal(state.round.openingSwitchUsed, true);

  // Second switch must be rejected
  const second = Engine.applySwitchStarter(state, 0);
  assert.equal(second.ok, false);
  assert.equal(second.reason, 'invalid_state');

  // When neither has double (mandatoryAnyBalak false), switch is allowed
  const freeState = Engine.createInitialState();
  freeState.round.phase = 'playing';
  freeState.round.chain = [];
  freeState.round.mandatoryBalak = null;
  freeState.round.mandatoryAnyBalak = false;
  freeState.round.currentTurn = 0;
  freeState.round.starterSeat = 0;
  freeState.round.hands = [[tile(0, 1)], [], [tile(2, 3)], []];
  const freeSwitch = Engine.applySwitchStarter(freeState, 0);
  assert.equal(freeSwitch.ok, true);
  assert.equal(freeState.round.mandatoryAnyBalak, false);
});

test('Engine.rotateQueue rotates loser team out and resets scores/matches', () => {
  const state = Engine.createInitialState();
  state.teams.a = { name: 'Alpha', players: ['A1', 'A2'], avatar: '🐻', score: 10, matches: 2 };
  state.teams.b = { name: 'Beta', players: ['B1', 'B2'], avatar: '🐸', score: 5, matches: 1 };
  state.waitingTeams = [{ name: 'Gamma', players: ['G1', 'G2'], avatar: '🦊' }];

  const res = Engine.rotateQueue(state, 'a');
  assert.equal(res.ok, true);
  assert.equal(state.teams.a.score, 0);
  assert.equal(state.teams.a.matches, 0);
  assert.equal(state.teams.b.name, 'Gamma');
  assert.equal(state.teams.b.score, 0);
  assert.equal(state.teams.b.matches, 0);
  assert.equal(state.waitingTeams.length, 1);
  assert.equal(state.waitingTeams[0].name, 'Beta');
});

test('Engine.finalizeOutcome assigns a valid starterTeam seat using Rules.SEAT_TEAM', () => {
  const state = Engine.createInitialState();
  state.setTarget = 10;
  state.teams.a.score = 1;
  state.round.phase = 'playing';
  const outcome = Engine.finalizeOutcome(
    state,
    { winner: 'b', points: 1, type: 'biasa', label: 'Menang Biasa', finishingSeat: 1 },
    { teamHasHumanFn: () => false }
  );
  assert.equal(outcome.setWin, false);
  assert.equal(state.round.phase, 'round_over');
  assert.equal(Rules.SEAT_TEAM[outcome.result.aiChosenSeat], 'b');
});
