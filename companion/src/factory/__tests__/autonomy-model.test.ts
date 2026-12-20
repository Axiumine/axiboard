// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { AUTOPILOT_POINTS, MERGE_POINTS } from '@axiboard/shared/factory-consent-text';
import { applyState, autonomyAction, confirmationOf, levelChanged, levelRowLabel, levelRows, pickOutcome, runChoice } from '../autonomy-model';

describe('levelRows', () => {
  it('lists the four levels with their words, the current one marked', () => {
    const rows = levelRows('assisted', 12);
    expect(rows.map((row) => row.label)).toEqual(['L0 Manual', 'L1 Assisted', 'L2 To the pull request', 'L3 With merge']);
    expect(rows.map((row) => row.current)).toEqual([false, true, false, false]);
    expect(rows[3]?.description).toMatch(/full autopilot/);
  });

  it('closes L3 until ten jobs were merged, and says how many are', () => {
    expect(levelRows('assisted', 4).map((row) => row.lock)).toEqual([null, null, null, 'After 10 merged jobs (now 4).']);
    expect(levelRows('assisted', 10).map((row) => row.lock)).toEqual([null, null, null, null]);
  });
});

describe('pickOutcome', () => {
  it('does nothing for the level it is at, opens the confirmation for another, and tells a closed level', () => {
    const rows = levelRows('pr', 3);
    expect(pickOutcome(rows[2]!)).toBe('same');
    expect(pickOutcome(rows[1]!)).toBe('confirm');
    expect(pickOutcome(rows[3]!)).toBe('closed');
  });

  it('opens the confirmation of L3 once it is open', () => {
    expect(pickOutcome(levelRows('pr', 10)[3]!)).toBe('confirm');
  });
});

describe('confirmationOf', () => {
  it('going up to L2 says what will run without you, and its limits, and asks for no name', () => {
    const view = confirmationOf('assisted', 'pr', 12, 'Demo');
    expect(view.title).toBe('L2 To the pull request — Demo');
    expect(view.intro).toBe('From L1 Assisted. Going up to L2 To the pull request changes what runs without you:');
    expect(view.points).toEqual([expect.stringMatching(/start work by itself/)]);
    expect(view.extras).toEqual([{ title: 'While it runs by itself', points: AUTOPILOT_POINTS }]);
    expect(view.typed).toBe(false);
  });

  it('going up to L3 asks for the name, lists the merge rules and where the ten jobs are', () => {
    const view = confirmationOf('pr', 'merge', 12, 'Demo');
    expect(view.typed).toBe(true);
    expect(view.extras).toEqual([{ title: 'Merging alone', points: [...MERGE_POINTS, 'Jobs of this project merged so far: 12 of 10.'] }]);
  });

  it('going down says what stops', () => {
    const view = confirmationOf('merge', 'assisted', 12, 'Demo');
    expect(view.intro).toMatch(/Going down to L1 Assisted changes what stops/);
    expect(view.extras).toEqual([]);
    expect(view.typed).toBe(false);
  });
});

describe('the row of the level', () => {
  it('is read with the level and what it does', () => {
    expect(levelRowLabel('Autonomy', { autonomyLabel: 'L1 Assisted', autonomyNote: 'Jobs wait for you.' })).toBe('Autonomy: L1 Assisted. Jobs wait for you.');
  });
});

describe('autonomyAction', () => {
  it('names the level the user saw and the one chosen, and the project name typed for L3', () => {
    expect(autonomyAction({ from: 'pr', to: 'assisted' }, undefined, false)).toEqual({ op: 'autonomy', from: 'pr', to: 'assisted' });
    expect(autonomyAction({ from: 'pr', to: 'merge' }, 'Demo', false)).toEqual({ op: 'autonomy', from: 'pr', to: 'merge', typed: 'Demo' });
  });

  it('asks to queue the marked work at once', () => {
    expect(autonomyAction({ from: 'assisted', to: 'pr' }, undefined, true)).toEqual({ op: 'autonomy', from: 'assisted', to: 'pr', runNow: true });
    expect(autonomyAction({ from: 'pr', to: 'merge' }, 'Demo', true)).toEqual({ op: 'autonomy', from: 'pr', to: 'merge', typed: 'Demo', runNow: true });
  });
});

describe('applyState', () => {
  const base = { typed: false, text: '', projectName: 'Demo', busy: false, error: null };

  it('is ready when nothing waits and no name is wanted', () => {
    expect(applyState(base)).toEqual({ ready: true, changed: false });
  });

  it('waits for the exact project name for L3', () => {
    expect(applyState({ ...base, typed: true, text: 'dem' }).ready).toBe(false);
    expect(applyState({ ...base, typed: true, text: 'Demo' }).ready).toBe(true);
    expect(applyState({ ...base, typed: true, text: 'Demo ' }).ready).toBe(false);
  });

  it('waits while a request is on its way', () => {
    expect(applyState({ ...base, busy: true }).ready).toBe(false);
  });

  it('is out of date when the engine says the level changed meanwhile: only Close is left', () => {
    expect(applyState({ ...base, error: 'The level is now L2 To the pull request.' })).toEqual({ ready: false, changed: true });
    expect(applyState({ ...base, error: 'Type the project name to confirm.' })).toEqual({ ready: true, changed: false });
  });
});

describe('levelChanged', () => {
  it('reads the engine\'s answer', () => {
    expect(levelChanged('The level is now L3.')).toBe(true);
    expect(levelChanged('Nothing')).toBe(false);
    expect(levelChanged(null)).toBe(false);
  });
});

describe('runChoice', () => {
  it('counts the marked items, and is off when none is marked, with the reason', () => {
    expect(runChoice(2)).toEqual({ label: 'Apply and run 2 marked items now', disabled: false, hint: null });
    expect(runChoice(1).label).toBe('Apply and run 1 marked item now');
    expect(runChoice(0)).toEqual({
      label: 'Apply and run the marked items now', disabled: true, hint: 'Nothing is marked: mark items in the plan, the todos or the issues, or use Run the queue.',
    });
  });
});
