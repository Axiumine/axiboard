// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { DONE_SHOWN, SEEN, buttonRequest, boardOf, jobLabel, composerOf, directRequest, hasWords, inboxOf, inboxRow, jobById, jobRow, overviewLine, reportButtons, reportOf, waitingMeta, wordsRequest } from '../jobs-model';
import { NOW, makeJob, makeState } from '../testing/jobs';

describe('a job of the board', () => {
  it("says its source, stage, round, cost and age with the desktop's words", () => {
    const row = jobRow(makeJob({ source: 'issue', itemKey: 'issue:12', risk: 'high', gate: 'PASS', reviewers: { code: 'opus' }, reviews: { code: 'CHANGES' }, prNumber: 3, active: true }), makeState(), NOW);
    expect(row).toMatchObject({
      source: 'Issue #12',
      title: 'Add the thing',
      stage: 'Build',
      risk: 'Risk high',
      round: 'Round 1/3',
      cost: '$0.50',
      age: '1h',
      pr: 'PR #3',
      active: true,
      reason: null,
      waiting: null,
    });
    expect(row.chips.map((chip) => chip.text)).toEqual(['Gate PASS', 'code CHANGES']);
  });

  it('is read by a screen reader with all it draws: the source, stage, risk, round, why it waits, the checks, the cost, age, pull request and whether it is active', () => {
    const row = jobRow(makeJob({ source: 'issue', itemKey: 'issue:12', risk: 'high', gate: 'PASS', reviewers: { code: 'opus' }, reviews: { code: 'CHANGES' }, prNumber: 3, active: true }), makeState(), NOW);
    expect(jobLabel(row)).toBe('Add the thing. Issue #12. Build. Risk high. Round 1/3. Gate PASS. code CHANGES. $0.50. 1h. PR #3. Active');
    const queued = jobRow(makeJob({ stage: 'queued', round: 0 }), makeState({ paused: false, startedToday: 5 }), NOW);
    expect(jobLabel(queued)).toBe('Add the thing. Todo. Queued. Waiting: the daily limit of 5 jobs is reached. $0.50. 1h');
    expect(jobLabel(jobRow(makeJob({ stage: 'rejected', question: 'Too\nbig' }), makeState(), NOW))).toContain('Rejected. Round 1/3. Too big.');
  });

  it('says a branch with no pull request is "Branch ready", and has no round before it starts', () => {
    expect(jobRow(makeJob({ stage: 'pr-ready', round: 0 }), makeState(), NOW)).toMatchObject({ stage: 'Branch ready', round: null, pr: null });
  });

  it('gives the reason of a rejection on one line', () => {
    expect(jobRow(makeJob({ stage: 'rejected', question: 'Too\nbig' }), makeState(), NOW).reason).toBe('Too big');
  });

  it('says why a queued job waits', () => {
    const queued = makeJob({ stage: 'queued' });
    expect(jobRow(queued, makeState({ startedToday: 5 }), NOW).waiting).toBe('Waiting: the daily limit of 5 jobs is reached');
    expect(jobRow(queued, makeState({ running: 3 }), NOW).waiting).toBe('Waiting for a free slot: 3 of 3 jobs run');
    expect(jobRow(queued, makeState({ paused: true, running: 3 }), NOW).waiting).toBeNull();
  });
});

describe('the board', () => {
  it('has the columns that have a job, in the order of the pipeline, and leaves the inbox out', () => {
    const state = makeState({ jobs: [makeJob({ id: 'a', stage: 'build' }), makeJob({ id: 'b', stage: 'queued' }), makeJob({ id: 'c', stage: 'needs-info' })] });
    expect(boardOf(state, NOW).map((column) => [column.label, column.rows.map((row) => row.id)])).toEqual([
      ['Queued', ['b']],
      ['Build', ['a']],
    ]);
  });

  it('shows the last finished jobs only, and all of them when asked', () => {
    const jobs = Array.from({ length: DONE_SHOWN + 2 }, (_, i) => makeJob({ id: `d${i}`, stage: 'merged', updatedAt: new Date(Date.UTC(2026, 11, 1, i)).toISOString() }));
    const [column] = boardOf(makeState({ jobs }), NOW);
    expect(column?.rows).toHaveLength(DONE_SHOWN);
    expect(column?.more).toBe(2);
    expect(boardOf(makeState({ jobs }), NOW, true)[0]).toMatchObject({ more: 0 });
    expect(boardOf(makeState({ jobs }), NOW, true)[0]?.rows).toHaveLength(DONE_SHOWN + 2);
  });
});

describe('the inbox', () => {
  it("lists what needs the user, the oldest first, and what is ready, with the desktop's buttons", () => {
    const jobs = [
      makeJob({ id: 'q', stage: 'needs-info', question: 'Which table?', updatedAt: '2026-12-18T09:00:00Z' }),
      makeJob({ id: 's', stage: 'needs-human', humanReason: 'spec-review', hasWorktree: true, updatedAt: '2026-12-18T08:00:00Z' }),
      makeJob({ id: 'r', stage: 'pr-ready', prNumber: 4, prUrl: 'https://x/4', hasWorktree: true }),
    ];
    const parts = inboxOf(jobs);
    expect(parts.map((part) => [part.key, part.label, part.rows.map((row) => row.id)])).toEqual([
      ['needs', 'Needs you', ['s', 'q']],
      ['ready', 'Pull requests ready', ['r']],
    ]);
    expect(parts[0]?.rows[0]).toMatchObject({ reason: 'Approve the spec', specReview: true, merge: null });
    expect(parts[0]?.rows[0]?.buttons).toEqual([
      { action: 'approve-spec', label: 'Approve spec', mode: null },
      { action: 'changes', label: 'Ask for changes', mode: 'changes' },
      { action: 'reject', label: 'Reject', mode: 'reject' },
    ]);
    expect(parts[0]?.rows[1]).toMatchObject({ reason: 'Question', question: 'Which table?' });
    expect(parts[1]?.rows[0]).toMatchObject({ reason: 'Ready for review', question: 'Ready for your review and merge.', pr: { number: 4, url: 'https://x/4' } });
  });

  it('names a group of branches with no pull request "Ready for you", and tells how to merge one', () => {
    const [part] = inboxOf([makeJob({ id: 'l', stage: 'pr-ready', folder: '/work/app', branch: 'job/l', baseBranch: 'main' })]);
    expect(part?.label).toBe('Ready for you');
    expect(part?.rows[0]?.merge).toEqual({
      text: 'Branch ready: merge job/l into main yourself (for example git merge job/l in the folder); the factory closes the job within 5 minutes after that.',
      command: 'git -C /work/app merge --no-ff job/l',
    });
    expect(inboxOf([])).toEqual([]);
    expect(inboxRow(makeJob({ stage: 'needs-human', humanReason: 'error', error: 'git failed' })).question).toBe('git failed');
  });
});

describe('the report', () => {
  it('has its groups, and none when nothing happened or the state has no report', () => {
    expect(reportOf(makeState())).toBeNull();
    const empty = { since: 's', merged: [], prReady: [], needsYou: [], stopped: [], decided: [] };
    expect(reportOf(makeState({ report: empty }))).toBeNull();
    const groups = reportOf(makeState({ report: { ...empty, merged: [{ jobId: 'm', title: 'Done' }] } }));
    expect(groups?.map((group) => group.label)).toEqual(['Merged']);
  });

  it('has two buttons on a computer that has the whole tab: seen, and the step down to the pull request for a project that merges alone', () => {
    expect(reportButtons(true, makeState({ level: 'pr' }))).toEqual([{ label: 'Got it', request: SEEN }]);
    expect(SEEN).toEqual({ op: 'seen' });
    expect(reportButtons(true, makeState({ level: 'merge', autonomy: 'merge' }))).toEqual([
      { label: 'Got it', request: SEEN },
      { label: 'Switch to L2 To the pull request', request: { op: 'autonomy', from: 'merge', to: 'pr' } },
    ]);
  });

  it('names no level seen when the state names none, and draws no button for a computer that has only the reduced tab (it refuses both requests)', () => {
    expect(reportButtons(true, makeState({ level: 'merge' })).at(1)?.request).toEqual({ op: 'autonomy', to: 'pr' });
    expect(reportButtons(false, makeState({ level: 'merge', autonomy: 'merge' }))).toEqual([]);
  });
});

describe('what the user says to a job', () => {
  it("has the desktop's box of words for each button", () => {
    expect(composerOf('answer')).toEqual({ title: 'Your answer', confirm: 'Send', message: undefined, destructive: false });
    expect(composerOf('changes')).toMatchObject({ title: 'What should change in the spec?', confirm: 'Send changes', message: 'The spec will be written again with your words, and you approve it before the build starts.' });
    expect(composerOf('reject')).toMatchObject({ title: 'Why reject it?', confirm: 'Reject', destructive: true });
    expect(composerOf('feedback').title).toBe('What should change?');
  });

  it('needs words, as on the desktop', () => {
    expect(hasWords('  ')).toBe(false);
    expect(hasWords(' yes ')).toBe(true);
  });

  it('names the job, the action and the stage the phone saw', () => {
    const job = makeJob({ id: 'x', stage: 'needs-info' });
    expect(wordsRequest(job, 'answer', 'yes')).toEqual({ op: 'job', jobId: 'x', action: { op: 'answer', text: 'yes' }, stage: 'needs-info' });
    expect(wordsRequest(job, 'feedback', 'more')).toEqual({ op: 'job', jobId: 'x', action: { op: 'feedback', text: 'more' }, stage: 'needs-info' });
    expect(wordsRequest(job, 'changes', 'less')).toEqual({ op: 'job', jobId: 'x', action: { op: 'feedback', text: 'less' }, stage: 'needs-info' });
    expect(wordsRequest(job, 'reject', 'no')).toEqual({ op: 'job', jobId: 'x', action: { op: 'reject', reason: 'no' }, stage: 'needs-info' });
    expect(directRequest(job, 'retry')).toEqual({ op: 'job', jobId: 'x', action: { op: 'retry' }, stage: 'needs-info' });
    expect(directRequest(job, 'stop')).toMatchObject({ action: { op: 'stop' } });
    expect(directRequest(job, 'approve-spec')).toMatchObject({ action: { op: 'approve-spec' } });
    expect(buttonRequest(job, 'approve-spec')).toEqual(directRequest(job, 'approve-spec'));
    expect(buttonRequest(job, 'retry')).toEqual(directRequest(job, 'retry'));
    expect(buttonRequest(job, 'answer')).toBeNull();
    expect(buttonRequest(job, 'reject')).toBeNull();
  });

  it('finds a job of the state by its id', () => {
    const state = makeState({ jobs: [makeJob({ id: 'a' })] });
    expect(jobById(state, 'a')?.id).toBe('a');
    expect(jobById(state, 'b')).toBeUndefined();
    expect(jobById(state, null)).toBeUndefined();
  });
});

describe('the count of the tab and the row of the Overview', () => {
  const jobs = [makeJob({ id: 'a', stage: 'needs-info' }), makeJob({ id: 'b', stage: 'pr-ready' }), makeJob({ id: 'c', stage: 'build' })];

  it('count the jobs that need the user and the ones that are ready', () => {
    expect(waitingMeta(makeState({ jobs }))).toBe('2');
    expect(overviewLine(makeState({ jobs }))).toBe('Factory: 1 need you, 1 ready');
  });

  it('say nothing for none, for a factory that is off, or while the state is not there', () => {
    expect(waitingMeta(makeState({ jobs: [makeJob()] }))).toBeUndefined();
    expect(waitingMeta(makeState({ jobs, enabled: false }))).toBeUndefined();
    expect(waitingMeta(undefined)).toBeUndefined();
    expect(overviewLine(makeState({ jobs, enabled: false }))).toBeNull();
    expect(overviewLine(undefined)).toBeNull();
  });
});
