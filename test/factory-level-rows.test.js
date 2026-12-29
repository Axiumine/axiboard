// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/factory-level-rows.ts, which the phone and the terminal draw from.
const paths = require('../testing/paths');
const assert = require('node:assert/strict');
const { describe, it } = require('node:test');
const { AUTOPILOT_POINTS, MERGE_POINTS, MERGE_RISKS } = require(paths.file('shared/src/factory-consent-text'));
const { applyState, autonomyAction, confirmationOf, levelChanged, levelRowLabel, levelRows, pickOutcome, runChoice } = require(paths.file('shared/src/factory-level-rows'));

describe('levelRows', () => {
  it('lists the four levels with their words, the current one marked', () => {
    const rows = levelRows('assisted');
    assert.deepStrictEqual(
      rows.map((row) => row.label),
      ['L0 Manual', 'L1 Assisted', 'L2 To the pull request', 'L3 With merge'],
    );
    assert.deepStrictEqual(
      rows.map((row) => row.current),
      [false, true, false, false],
    );
    assert.match(rows[3]?.description, /full autopilot/);
  });
  it('leaves L3 open from the first day: it says what it does, with nobody reading the pull requests first', () => {
    const [, , , merge] = levelRows('assisted');
    assert.partialDeepStrictEqual(merge, { value: 'merge', current: false });
    assert.match(merge?.description, /with nobody reading them first/);
    assert.ok(!('lock' in merge));
  });
});
describe('pickOutcome', () => {
  it('does nothing for the level it is at, and opens the confirmation for any other, L3 included', () => {
    const rows = levelRows('pr');
    assert.strictEqual(pickOutcome(rows[2]), 'same');
    assert.strictEqual(pickOutcome(rows[1]), 'confirm');
    assert.strictEqual(pickOutcome(rows[3]), 'confirm');
  });
});
describe('confirmationOf', () => {
  it('going up to L2 says what will run without you, and its limits, and asks for no name', () => {
    const view = confirmationOf('assisted', 'pr', 'Demo');
    assert.strictEqual(view.title, 'L2 To the pull request — Demo');
    assert.strictEqual(view.intro, 'From L1 Assisted. Going up to L2 To the pull request changes what runs without you:');
    assert.strictEqual(view.points.length, 1);
    assert.match(view.points[0], /start work by itself/);
    assert.deepStrictEqual(view.extras, [{ title: 'While it runs by itself', points: AUTOPILOT_POINTS }]);
    assert.strictEqual(view.typed, false);
  });
  it('going up to L3 asks for the name, lists the merge rules and explains the risks, with no count of merged jobs', () => {
    const view = confirmationOf('pr', 'merge', 'Demo');
    assert.strictEqual(view.typed, true);
    assert.deepStrictEqual(view.extras, [{ title: 'Merging alone', points: MERGE_POINTS }, MERGE_RISKS]);
  });
  it('going down says what stops', () => {
    const view = confirmationOf('merge', 'assisted', 'Demo');
    assert.match(view.intro, /Going down to L1 Assisted changes what stops/);
    assert.deepStrictEqual(view.extras, []);
    assert.strictEqual(view.typed, false);
  });
});
describe('the row of the level', () => {
  it('is read with the level and what it does', () => {
    assert.strictEqual(levelRowLabel('Autonomy', { autonomyLabel: 'L1 Assisted', autonomyNote: 'Jobs wait for you.' }), 'Autonomy: L1 Assisted. Jobs wait for you.');
  });
});
describe('autonomyAction', () => {
  it('names the level the user saw and the one chosen, and the project name typed for L3', () => {
    assert.deepStrictEqual(autonomyAction({ from: 'pr', to: 'assisted' }, undefined, false), { op: 'autonomy', from: 'pr', to: 'assisted' });
    assert.deepStrictEqual(autonomyAction({ from: 'pr', to: 'merge' }, 'Demo', false), { op: 'autonomy', from: 'pr', to: 'merge', typed: 'Demo' });
  });
  it('asks to queue the marked work at once', () => {
    assert.deepStrictEqual(autonomyAction({ from: 'assisted', to: 'pr' }, undefined, true), { op: 'autonomy', from: 'assisted', to: 'pr', runNow: true });
    assert.deepStrictEqual(autonomyAction({ from: 'pr', to: 'merge' }, 'Demo', true), { op: 'autonomy', from: 'pr', to: 'merge', typed: 'Demo', runNow: true });
  });
});
describe('applyState', () => {
  const base = { typed: false, text: '', projectName: 'Demo', busy: false, error: null };
  it('is ready when nothing waits and no name is wanted', () => {
    assert.deepStrictEqual(applyState(base), { ready: true, changed: false });
  });
  it('waits for the exact project name for L3', () => {
    assert.strictEqual(applyState({ ...base, typed: true, text: 'dem' }).ready, false);
    assert.strictEqual(applyState({ ...base, typed: true, text: 'Demo' }).ready, true);
    assert.strictEqual(applyState({ ...base, typed: true, text: 'Demo ' }).ready, false);
  });
  it('waits while a request is on its way', () => {
    assert.strictEqual(applyState({ ...base, busy: true }).ready, false);
  });
  it('is out of date when the engine says the level changed meanwhile: only Close is left', () => {
    assert.deepStrictEqual(applyState({ ...base, error: 'The level is now L2 To the pull request.' }), { ready: false, changed: true });
    assert.deepStrictEqual(applyState({ ...base, error: 'Type the project name to confirm.' }), { ready: true, changed: false });
  });
});
describe('levelChanged', () => {
  it("reads the engine's answer", () => {
    assert.strictEqual(levelChanged('The level is now L3.'), true);
    assert.strictEqual(levelChanged('Nothing'), false);
    assert.strictEqual(levelChanged(null), false);
  });
});
describe('runChoice', () => {
  it('counts the marked items, and is off when none is marked, with the reason', () => {
    assert.deepStrictEqual(runChoice(2), { label: 'Apply and run 2 marked items now', disabled: false, hint: null });
    assert.strictEqual(runChoice(1).label, 'Apply and run 1 marked item now');
    assert.deepStrictEqual(runChoice(0), {
      label: 'Apply and run the marked items now',
      disabled: true,
      hint: 'Nothing is marked: mark items in the plan, the todos or the issues, or use Run the queue.',
    });
  });
});
