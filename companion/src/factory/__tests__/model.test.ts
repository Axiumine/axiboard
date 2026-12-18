// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import type { FactoryJobDto } from '@axiboard/shared/remote/dto-factory';
import {
  ACTION_LABELS, DONE_SHOWN, JOB_GROUPS, REASON_LABELS, STAGE_LABELS, STOP_ALL, actionsOf, askOf, autopilotLine, canStopAll, formatAge, formatCost, groupsOf, inboxOf, jobLine,
  pauseRequest, proposalConfirmation, reportLines, requestFor, stateLine, takesText,
} from '../model';

const job = (over: Partial<FactoryJobDto> = {}): FactoryJobDto => ({
  id: 'j1', seq: 1, title: 'Add the thing', source: 'todo', stage: 'build', level: 'pr', round: 1, roundLimit: 3, reviews: {}, costUsd: 0.5,
  active: false, updatedAt: '2026-12-18T10:00:00Z', ...over,
});
const NOW = Date.parse('2026-12-18T12:00:00Z');

describe('labels', () => {
  it('has a word for every stage, reason and action', () => {
    expect(Object.keys(STAGE_LABELS)).toHaveLength(14);
    expect(Object.keys(REASON_LABELS)).toHaveLength(9);
    expect(Object.keys(ACTION_LABELS)).toHaveLength(5);
  });

  it('puts every stage of the pipeline that is not in the inbox in one group', () => {
    const grouped = JOB_GROUPS.flatMap((group) => group.stages);
    expect(grouped.sort()).toEqual(Object.keys(STAGE_LABELS).filter((stage) => stage !== 'needs-info' && stage !== 'needs-human').sort());
  });
});

describe('inboxOf', () => {
  it('lists the jobs that wait for the user, the oldest first', () => {
    const jobs = [
      job({ id: 'a', stage: 'needs-human', updatedAt: '2026-12-18T11:00:00Z' }),
      job({ id: 'b', stage: 'build' }),
      job({ id: 'c', stage: 'needs-info', updatedAt: '2026-12-18T09:00:00Z' }),
    ];
    expect(inboxOf(jobs).map((j) => j.id)).toEqual(['c', 'a']);
  });
});

describe('groupsOf', () => {
  it('groups by stage, the last updated first, and leaves out an empty group', () => {
    const groups = groupsOf([
      job({ id: 'a', stage: 'build', updatedAt: '2026-12-18T09:00:00Z' }),
      job({ id: 'b', stage: 'gate', updatedAt: '2026-12-18T11:00:00Z' }),
      job({ id: 'c', stage: 'pr-ready' }),
    ]);
    expect(groups.map((g) => [g.key, g.jobs.map((j) => j.id)])).toEqual([['build', ['b', 'a']], ['pr', ['c']]]);
  });

  it('shows the last finished jobs only, and says how many more there are', () => {
    const done = Array.from({ length: DONE_SHOWN + 3 }, (_, i) => job({ id: `d${i}`, stage: 'merged', updatedAt: new Date(Date.UTC(2026, 11, 1, i)).toISOString() }));
    const [group] = groupsOf(done);
    expect(group?.jobs).toHaveLength(DONE_SHOWN);
    expect(group?.jobs[0]?.id).toBe(`d${DONE_SHOWN + 2}`);
    expect(group?.more).toBe(3);
  });
});

describe('actionsOf', () => {
  it('offers what each state of a job allows, and never a merge', () => {
    expect(actionsOf({ stage: 'needs-info' })).toEqual(['answer', 'reject']);
    expect(actionsOf({ stage: 'needs-human', humanReason: 'spec-review' })).toEqual(['approve-spec', 'feedback', 'reject']);
    expect(actionsOf({ stage: 'needs-human', humanReason: 'error' })).toEqual(['retry', 'feedback', 'reject']);
    expect(actionsOf({ stage: 'needs-human', humanReason: 'gate' })).toEqual(['feedback', 'reject']);
    expect(actionsOf({ stage: 'needs-human' })).toEqual(['feedback', 'reject']);
    expect(actionsOf({ stage: 'pr-ready' })).toEqual(['feedback']);
    expect(actionsOf({ stage: 'stopped' })).toEqual(['retry', 'reject']);
    expect(actionsOf({ stage: 'build' })).toEqual([]);
    expect(actionsOf({ stage: 'merged' })).toEqual([]);
  });

  it('asks for words for an answer, feedback and a reason, and for nothing else', () => {
    expect(['answer', 'feedback', 'reject'].every((a) => takesText(a as never))).toBe(true);
    expect(takesText('retry')).toBe(false);
    expect(takesText('approve-spec')).toBe(false);
  });
});

describe('requests', () => {
  it('names the job, the action and the stage the phone saw', () => {
    const j = job({ id: 'x', stage: 'needs-info' });
    expect(requestFor(j, 'answer', 'yes')).toEqual({ op: 'job', jobId: 'x', action: { op: 'answer', text: 'yes' }, stage: 'needs-info' });
    expect(requestFor(j, 'feedback', 'more')).toEqual({ op: 'job', jobId: 'x', action: { op: 'feedback', text: 'more' }, stage: 'needs-info' });
    expect(requestFor(j, 'reject', '')).toEqual({ op: 'job', jobId: 'x', action: { op: 'reject', reason: '' }, stage: 'needs-info' });
    expect(requestFor(j, 'retry')).toEqual({ op: 'job', jobId: 'x', action: { op: 'retry' }, stage: 'needs-info' });
    expect(requestFor(j, 'approve-spec')).toEqual({ op: 'job', jobId: 'x', action: { op: 'approve-spec' }, stage: 'needs-info' });
  });

  it('pauses, resumes and stops all', () => {
    expect(pauseRequest(true)).toEqual({ op: 'pause', on: true });
    expect(pauseRequest(false)).toEqual({ op: 'pause', on: false });
    expect(STOP_ALL).toEqual({ op: 'stop-all' });
  });

  it('has something to stop while a job is not final', () => {
    expect(canStopAll([job({ stage: 'merged' }), job({ stage: 'stopped' }), job({ stage: 'rejected' })])).toBe(false);
    expect(canStopAll([job({ stage: 'merged' }), job({ stage: 'queued' })])).toBe(true);
    expect(canStopAll([])).toBe(false);
  });
});

describe('texts', () => {
  it('formats a cost', () => {
    expect(formatCost(0)).toBe('$0');
    expect(formatCost(-1)).toBe('$0');
    expect(formatCost(0.004)).toBe('<$0.01');
    expect(formatCost(0.456)).toBe('$0.46');
  });

  it('formats an age', () => {
    expect(formatAge('2026-12-18T11:59:30Z', NOW)).toBe('just now');
    expect(formatAge('2026-12-18T11:55:00Z', NOW)).toBe('5m');
    expect(formatAge('2026-12-18T09:00:00Z', NOW)).toBe('3h');
    expect(formatAge('2026-12-15T12:00:00Z', NOW)).toBe('3d');
    expect(formatAge('not a date', NOW)).toBe('just now');
  });

  it('says a job\'s stage, round, cost and age', () => {
    expect(jobLine(job({ updatedAt: '2026-12-18T11:00:00Z' }), NOW)).toBe('Build · round 1 of 3 · $0.50 · 1h');
    expect(jobLine(job({ stage: 'queued', round: 0, costUsd: 0, updatedAt: '2026-12-18T12:00:00Z' }), NOW)).toBe('Queued · $0 · just now');
  });

  it('says not measured, never $0, for the runs of a provider that reports no cost, with the tokens when known', () => {
    const codex = (over = {}) => ({ stage: 'build', provider: 'codex' as const, model: 'm', costUsd: 0, costNotMeasured: true as const, at: '2026-12-18T10:00:00Z', ...over });
    const claude = { stage: 'spec', provider: 'claude' as const, model: 'opus', costUsd: 0.5, at: '2026-12-18T10:00:00Z' };
    const at = { updatedAt: '2026-12-18T11:00:00Z' };
    expect(jobLine(job({ costUsd: 0, runs: [codex()], ...at }), NOW)).toBe('Build · round 1 of 3 · not measured · 1h');
    expect(jobLine(job({ costUsd: 0, runs: [codex({ tokens: { input: 1500, output: 120 } })], ...at }), NOW)).toBe('Build · round 1 of 3 · not measured (1.5k in, 120 out) · 1h');
    expect(jobLine(job({ costUsd: 0.5, runs: [claude, codex({ tokens: { input: 2_500_000, output: 999 } })], ...at }), NOW)).toBe('Build · round 1 of 3 · $0.50 + not measured (2.5M in, 999 out) · 1h');
    expect(jobLine(job({ costUsd: 0.5, runs: [claude], ...at }), NOW)).toBe('Build · round 1 of 3 · $0.50 · 1h');
  });

  it('says what a job asks: the reason, the question, or the error when there is no question', () => {
    expect(askOf({ humanReason: 'spec-review', question: 'Which table?' })).toEqual(['Approve the spec', 'Which table?']);
    expect(askOf({ humanReason: 'error', error: 'git failed' })).toEqual(['A stage failed to run', 'git failed']);
    expect(askOf({ question: 'Why?', error: 'ignored' })).toEqual(['Why?']);
    expect(askOf({})).toEqual([]);
  });

  it('says the state of the factory', () => {
    const base = { enabled: true, paused: false, running: 0, concurrency: 2, quota: null };
    expect(stateLine({ ...base, enabled: false })).toBe('Off for this project');
    expect(stateLine({ ...base, paused: true })).toBe('Paused');
    const quota = { sessionPercent: 90, weekPercent: 10, resetsAt: null };
    expect(stateLine({ ...base, quota: { ...quota, pausedBy: 'quota' } })).toBe('Waiting for the usage window');
    expect(stateLine({ ...base, quota: { ...quota, pausedBy: 'unreadable' } })).toBe('Waiting: the usage cannot be read');
    expect(stateLine({ ...base, quota: { ...quota, pausedBy: null } })).toBe('Idle');
    expect(stateLine({ ...base, running: 1 })).toBe('Running 1 of 2');
  });

  it('says the autopilot is read only', () => {
    expect(autopilotLine(true)).toBe('Autopilot: on (set on the computer)');
    expect(autopilotLine(false)).toBe('Autopilot: off (set on the computer)');
  });

  it('tells the report in lines, and nothing when there is none or nothing happened', () => {
    expect(reportLines(undefined)).toEqual([]);
    const entry = (title: string) => ({ jobId: title, title });
    expect(reportLines({ since: 's', merged: [], prReady: [], needsYou: [], stopped: [], decided: [] })).toEqual([]);
    expect(reportLines({
      since: 's', merged: [entry('A'), entry('B')], prReady: [entry('C')], needsYou: [entry('D')],
      stopped: [{ ...entry('E'), why: 'stopped' }], decided: [{ ...entry('F'), decision: 'APPROVE' }],
    })).toEqual(['Merged: A, B', 'PR ready: C', 'Needs you: D', 'Stopped: E', 'Decided alone: F']);
  });
});

describe('proposalConfirmation', () => {
  it('confirms what the engine wrote of the action, not the label of the judge that read strangers\' texts', () => {
    const proposal = { label: 'Pause', description: 'Reject the job "Add the thing" and close its pull request.', action: { op: 'job' } };
    expect(proposalConfirmation(proposal)).toEqual({ title: 'Run this action?', message: 'Reject the job "Add the thing" and close its pull request.' });
    expect(proposalConfirmation(proposal).message).not.toContain('Pause');
  });
});
