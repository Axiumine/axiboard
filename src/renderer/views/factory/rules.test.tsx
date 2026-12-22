// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rules of how far the factory goes by itself (shared/src/factory-rules.ts): one table for the engine, the form of the desktop
// and the one of the phone.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { RULE_NUMBERS, RULE_SWITCHES, defaultRules, normalizeRules, rulesOf } from '../../../../shared/src/factory-rules';
import { drawerActions, drawerLabel } from '../../../../shared/src/factory-job-actions';
import { queuedNote } from '../../../../shared/src/factory-board-model';
import { adjustedFields } from '../../../../shared/src/factory-settings-adjusted';
import { blankFields, draftOf, rebase, settingsPatch } from '../../../../shared/src/factory-settings-draft';
import { settingsOf } from './panels.scenarios';
import { LimitFields } from './SettingsFields';

afterEach(cleanup);

describe('the table', () => {
  test('every rule has a default within its limits, and the forms list each one once', () => {
    const rules = defaultRules();
    const keys = [...RULE_NUMBERS, ...RULE_SWITCHES].map(({ key }) => key);
    expect(new Set(Object.keys(rules))).toEqual(new Set(keys));
    expect(new Set(keys).size).toBe(keys.length);
    for (const { key, min, max } of RULE_NUMBERS) {
      expect(rules[key]).toBeGreaterThanOrEqual(min);
      expect(rules[key]).toBeLessThanOrEqual(max);
    }
  });

  test('what was stored is fitted to the limits, and anything else is the default', () => {
    expect(normalizeRules(null)).toEqual(defaultRules());
    expect(normalizeRules({ checksWaitMinutes: 1, checkBase: false })).toEqual({ ...defaultRules(), checksWaitMinutes: 5, checkBase: false });
    expect(normalizeRules({ checksWaitMinutes: 12.4, checkBase: 'no' })).toEqual({ ...defaultRules(), checksWaitMinutes: 12 });
    expect(normalizeRules({ checksWaitMinutes: Number.NaN })).toEqual(defaultRules());
  });

  test('settings of before the rules have the defaults', () => {
    expect(rulesOf({})).toEqual(defaultRules());
  });
});

describe('the form', () => {
  const settings = settingsOf();
  const draft = draftOf(settings, []);

  test('a number and a switch change the rules of the draft', () => {
    const onChange = vi.fn();
    render(<LimitFields draft={draft} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Wait for checks'), { target: { value: '30' } });
    expect(onChange).toHaveBeenLastCalledWith({ rules: { ...draft.rules, checksWaitMinutes: '30' } });
    fireEvent.click(screen.getByLabelText('Check the base branch before a build'));
    expect(onChange).toHaveBeenLastCalledWith({ rules: { ...draft.rules, checkBase: false } });
  });

  test('a save sends all the rules when one changed, a blank number keeps the value it had and is named', () => {
    const after = { ...draft, rules: { ...draft.rules, checksWaitMinutes: ' ', checkBase: false } };
    expect(settingsPatch(draft, after, settings)).toEqual({ rules: { ...rulesOf(settings), checkBase: false } });
    expect(settingsPatch(draft, draft, settings)).toEqual({});
    expect(blankFields(after)).toEqual(['Wait for checks']);
  });

  test('a rule changed elsewhere stays when another one is edited here', () => {
    const edited = { ...draft, rules: { ...draft.rules, checkBase: false } };
    const fresh = { ...draft, rules: { ...draft.rules, checksWaitMinutes: '45' } };
    expect(rebase({ saved: draft, draft: edited }, fresh).draft.rules).toEqual({ ...draft.rules, checksWaitMinutes: '45', checkBase: false });
  });

  test('a number the engine fitted is named', () => {
    const sent = { rules: { ...defaultRules(), checksWaitMinutes: 1 } };
    expect(adjustedFields(sent, settingsOf({ rules: { ...defaultRules(), checksWaitMinutes: 5 } }))).toEqual(['Wait for checks 1 to 5']);
  });
});

describe('a job that waits for something outside the factory', () => {
  const state = { startedToday: 0, running: 0, paused: false, settings: { dailyJobs: 5, concurrency: 1 } };

  test('the card says what for', () => {
    expect(queuedNote({ stage: 'merging', waitsFor: 'checks' }, state)).toBe('Waiting for the checks of the pull request');
    expect(queuedNote({ stage: 'merging', waitsFor: 'queue' }, state)).toBe('Waiting in the merge queue');
    for (const stage of ['stopped', 'rejected'] as const) expect(queuedNote({ stage, waitsFor: 'queue' }, state)).toBe('The merge queue still holds its commit: it may land');
    expect(queuedNote({ stage: 'queued', resumeStage: 'build', waitsFor: 'base', baseBranch: 'develop' }, state)).toBe('Waiting: the checks fail on develop itself');
    expect(queuedNote({ stage: 'queued', waitsFor: 'base' }, state)).toBe('Waiting: the checks fail on the base branch itself');
  });

  test('a job held by its base branch can be started anyway', () => {
    const held = { stage: 'queued', waitsFor: 'base' } as const;
    expect(drawerActions(held)).toEqual(['stop', 'retry', 'reject']);
    expect(drawerLabel(held, 'retry')).toBe('Start anyway');
    expect(drawerLabel(held, 'stop')).toBe('Stop');
    expect(drawerLabel({ stage: 'stopped' }, 'retry')).toBe('Retry');
    expect(drawerActions({ stage: 'queued' })).toEqual(['stop', 'reject']);
  });
});
