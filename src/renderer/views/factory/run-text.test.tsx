// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, test } from 'vitest';
import { OPEN_APP_NOTE, RUN_TEXT, machineText, providerPauseText, quotaText, runChips, runHeadline, slotsText, todayText } from '../../../../shared/src/factory-run-text';
import type { RunFacts } from '../../../../shared/src/factory-run-text';

describe('the run bar', () => {
  test('says the quota, or that it is unknown', () => {
    expect(quotaText(null)).toBe('Quota unknown');
    expect(quotaText({ sessionPercent: null, weekPercent: null, resetsAt: null, pausedBy: null })).toBe('Quota unknown');
    expect(quotaText({ sessionPercent: 41.6, weekPercent: null, resetsAt: null, pausedBy: null })).toBe('Quota 5h 42% · week ?');
  });

  test('says the machine and the counts', () => {
    expect(machineText(undefined)).toBe('The machine is busy: a new stage starts when it has room.');
    expect(machineText({ load: 3.14, cpus: 4, freeMb: 512 })).toBe('Load 3.1 on 4 CPUs, 512 MB of memory free. A new stage starts when the machine has room.');
    expect(slotsText(1, 3)).toBe('Slots 1/3');
    expect(todayText(2, 5)).toBe('Today 2/5 jobs');
  });

  test('has a chip for each reason no new stage starts, and none when nothing holds it back', () => {
    const facts = (over: Partial<RunFacts>): RunFacts => ({ paused: false, pausedWhy: undefined, quota: null, waitingFor: undefined, resources: undefined, ...over });
    const quota = { sessionPercent: 90, weekPercent: 10, resetsAt: null, pausedBy: 'quota' as const };
    expect(runChips(facts({}))).toEqual([]);
    expect(runChips(facts({ paused: true }))).toEqual([{ key: 'paused', label: 'Paused' }]);
    expect(runChips(facts({ paused: true, pausedWhy: 'Paused by Stop all.', quota }))).toEqual([
      { key: 'paused', label: 'Paused', title: 'Paused by Stop all.', why: 'Paused by Stop all.' },
      { key: 'quota', label: 'Paused: quota' },
    ]);
    expect(runChips(facts({ quota: { ...quota, pausedBy: 'unreadable' } }))).toEqual([{ key: 'quota', label: 'Paused: quota unreadable' }]);
    expect(runChips(facts({ waitingFor: 'budget' })).map(({ key, label }) => [key, label])).toEqual([['budget', 'Day cap reached']]);
    expect(runChips(facts({ waitingFor: 'resources' }))).toEqual([{ key: 'machine', label: 'Waiting for CPU or memory', title: machineText(undefined) }]);
  });

  test('says in a few words what holds the factory back first, else how many jobs run', () => {
    expect(
      runHeadline(
        [
          { key: 'paused', label: 'Paused' },
          { key: 'machine', label: 'Waiting for CPU or memory' },
        ],
        2,
        3,
      ),
    ).toBe('Paused');
    expect([runHeadline([], 2, 3), runHeadline([], 0, 3)]).toEqual(['Running 2 of 3', 'Idle']);
  });
});

describe('the buttons of the run bar', () => {
  test('say the same on every screen', () => {
    expect(RUN_TEXT).toEqual({
      queue: 'Run the queue',
      one: 'Run one item...',
      pause: 'Pause',
      resume: 'Resume',
      stopAll: 'Stop all',
      stopQuestion: 'Stop every running job?',
      autonomy: 'Autonomy',
    });
    expect(OPEN_APP_NOTE).toBe('Works only while Axiboard is open.');
  });

  test('a paused provider names itself and the reason', () => {
    expect(providerPauseText('codex', 'quota used up')).toBe('Codex paused: quota used up');
    expect(providerPauseText('opencode', 'login')).toBe('OpenCode paused: login');
  });
});
