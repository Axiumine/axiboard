// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/factory-jobs-rows.ts, which the phone and the terminal draw from.
const paths = require('../testing/paths');
const assert = require('node:assert/strict');
const { describe, it } = require('node:test');
const { DONE_SHOWN, SEEN, buttonRequest, boardOf, jobLabel, composerOf, directRequest, hasWords, inboxOf, inboxRow, jobById, jobRow, overviewLine, reportButtons, reportOf, waitingMeta, wordsRequest } = require(paths.file('shared/src/factory-jobs-rows'));
const { NOW, makeJob, makeState } = require('../testing/factory-jobs');

describe('a job of the board', () => {
  it("says its source, stage, round, cost and age with the desktop's words", () => {
    const row = jobRow(makeJob({ source: 'issue', itemKey: 'issue:12', risk: 'high', gate: 'PASS', reviewers: { code: 'opus' }, reviews: { code: 'CHANGES' }, prNumber: 3, active: true }), makeState(), NOW);
    assert.partialDeepStrictEqual(row, {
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
    assert.deepStrictEqual(
      row.chips.map((chip) => chip.text),
      ['Gate PASS', 'code CHANGES'],
    );
  });
  it('is read by a screen reader with all it draws: the source, stage, risk, round, why it waits, the checks, the cost, age, pull request and whether it is active', () => {
    const row = jobRow(makeJob({ source: 'issue', itemKey: 'issue:12', risk: 'high', gate: 'PASS', reviewers: { code: 'opus' }, reviews: { code: 'CHANGES' }, prNumber: 3, active: true }), makeState(), NOW);
    assert.strictEqual(jobLabel(row), 'Add the thing. Issue #12. Build. Risk high. Round 1/3. Gate PASS. code CHANGES. $0.50. 1h. PR #3. Active');
    const queued = jobRow(makeJob({ stage: 'queued', round: 0 }), makeState({ paused: false, startedToday: 5 }), NOW);
    assert.strictEqual(jobLabel(queued), 'Add the thing. Todo. Queued. Waiting: the daily limit of 5 jobs is reached. $0.50. 1h');
    assert.ok(jobLabel(jobRow(makeJob({ stage: 'rejected', question: 'Too\nbig' }), makeState(), NOW)).includes('Rejected. Round 1/3. Too big.'));
  });
  it('says a branch with no pull request is "Branch ready", and has no round before it starts', () => {
    assert.partialDeepStrictEqual(jobRow(makeJob({ stage: 'pr-ready', round: 0 }), makeState(), NOW), { stage: 'Branch ready', round: null, pr: null });
  });
  it('gives the reason of a rejection on one line', () => {
    assert.strictEqual(jobRow(makeJob({ stage: 'rejected', question: 'Too\nbig' }), makeState(), NOW).reason, 'Too big');
  });
  it('says why a queued job waits', () => {
    const queued = makeJob({ stage: 'queued' });
    assert.strictEqual(jobRow(queued, makeState({ startedToday: 5 }), NOW).waiting, 'Waiting: the daily limit of 5 jobs is reached');
    assert.strictEqual(jobRow(queued, makeState({ running: 3 }), NOW).waiting, 'Waiting for a free slot: 3 of 3 jobs run');
    assert.strictEqual(jobRow(queued, makeState({ paused: true, running: 3 }), NOW).waiting, null);
  });
});
describe('the board', () => {
  it('has the columns that have a job, in the order of the pipeline, and leaves the inbox out', () => {
    const state = makeState({ jobs: [makeJob({ id: 'a', stage: 'build' }), makeJob({ id: 'b', stage: 'queued' }), makeJob({ id: 'c', stage: 'needs-info' })] });
    assert.deepStrictEqual(
      boardOf(state, NOW).map((column) => [column.label, column.rows.map((row) => row.id)]),
      [
        ['Queued', ['b']],
        ['Build', ['a']],
      ],
    );
  });
  it('shows the last finished jobs only, and all of them when asked', () => {
    const jobs = Array.from({ length: DONE_SHOWN + 2 }, (_, i) => makeJob({ id: `d${i}`, stage: 'merged', updatedAt: new Date(Date.UTC(2026, 11, 1, i)).toISOString() }));
    const [column] = boardOf(makeState({ jobs }), NOW);
    assert.strictEqual(column?.rows.length, DONE_SHOWN);
    assert.strictEqual(column?.more, 2);
    assert.partialDeepStrictEqual(boardOf(makeState({ jobs }), NOW, true)[0], { more: 0 });
    assert.strictEqual(boardOf(makeState({ jobs }), NOW, true)[0]?.rows.length, DONE_SHOWN + 2);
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
    assert.deepStrictEqual(
      parts.map((part) => [part.key, part.label, part.rows.map((row) => row.id)]),
      [
        ['needs', 'Needs you', ['s', 'q']],
        ['ready', 'Pull requests ready', ['r']],
      ],
    );
    assert.partialDeepStrictEqual(parts[0]?.rows[0], { reason: 'Approve the spec', specReview: true, merge: null });
    assert.deepStrictEqual(parts[0]?.rows[0]?.buttons, [
      { action: 'approve-spec', label: 'Approve spec', mode: null },
      { action: 'changes', label: 'Ask for changes', mode: 'changes' },
      { action: 'reject', label: 'Reject', mode: 'reject' },
    ]);
    assert.partialDeepStrictEqual(parts[0]?.rows[1], { reason: 'Question', question: 'Which table?' });
    assert.partialDeepStrictEqual(parts[1]?.rows[0], { reason: 'Ready for review', question: 'Ready for your review and merge.', pr: { number: 4, url: 'https://x/4' } });
  });
  it('names a group of branches with no pull request "Ready for you", and tells how to merge one', () => {
    const [part] = inboxOf([makeJob({ id: 'l', stage: 'pr-ready', folder: '/work/app', branch: 'job/l', baseBranch: 'main' })]);
    assert.strictEqual(part?.label, 'Ready for you');
    assert.deepStrictEqual(part?.rows[0]?.merge, {
      text: 'Branch ready: merge job/l into main yourself (for example git merge job/l in the folder); the factory closes the job within 5 minutes after that.',
      command: 'git -C /work/app merge --no-ff job/l',
    });
    assert.deepStrictEqual(inboxOf([]), []);
    assert.strictEqual(inboxRow(makeJob({ stage: 'needs-human', humanReason: 'error', error: 'git failed' })).question, 'git failed');
  });
});
describe('the report', () => {
  it('has its groups, and none when nothing happened or the state has no report', () => {
    assert.strictEqual(reportOf(makeState()), null);
    const empty = { since: 's', merged: [], prReady: [], needsYou: [], stopped: [], decided: [] };
    assert.strictEqual(reportOf(makeState({ report: empty })), null);
    const groups = reportOf(makeState({ report: { ...empty, merged: [{ jobId: 'm', title: 'Done' }] } }));
    assert.deepStrictEqual(
      groups?.map((group) => group.label),
      ['Merged'],
    );
  });
  it('has two buttons on a computer that has the whole tab: seen, and the step down to the pull request for a project that merges alone', () => {
    assert.deepStrictEqual(reportButtons(true, makeState({ level: 'pr' })), [{ label: 'Got it', request: SEEN }]);
    assert.deepStrictEqual(SEEN, { op: 'seen' });
    assert.deepStrictEqual(reportButtons(true, makeState({ level: 'merge', autonomy: 'merge' })), [
      { label: 'Got it', request: SEEN },
      { label: 'Switch to L2 To the pull request', request: { op: 'autonomy', from: 'merge', to: 'pr' } },
    ]);
  });
  it('names no level seen when the state names none, and draws no button for a computer that has only the reduced tab (it refuses both requests)', () => {
    assert.deepStrictEqual(reportButtons(true, makeState({ level: 'merge' })).at(1)?.request, { op: 'autonomy', to: 'pr' });
    assert.deepStrictEqual(reportButtons(false, makeState({ level: 'merge', autonomy: 'merge' })), []);
  });
});
describe('what the user says to a job', () => {
  it("has the desktop's box of words for each button", () => {
    assert.deepStrictEqual(composerOf('answer'), { title: 'Your answer', confirm: 'Send', message: undefined, destructive: false });
    assert.partialDeepStrictEqual(composerOf('changes'), { title: 'What should change in the spec?', confirm: 'Send changes', message: 'The spec will be written again with your words, and you approve it before the build starts.' });
    assert.partialDeepStrictEqual(composerOf('reject'), { title: 'Why reject it?', confirm: 'Reject', destructive: true });
    assert.strictEqual(composerOf('feedback').title, 'What should change?');
  });
  it('needs words, as on the desktop', () => {
    assert.strictEqual(hasWords('  '), false);
    assert.strictEqual(hasWords(' yes '), true);
  });
  it('names the job, the action and the stage the phone saw', () => {
    const job = makeJob({ id: 'x', stage: 'needs-info' });
    assert.deepStrictEqual(wordsRequest(job, 'answer', 'yes'), { op: 'job', jobId: 'x', action: { op: 'answer', text: 'yes' }, stage: 'needs-info' });
    assert.deepStrictEqual(wordsRequest(job, 'feedback', 'more'), { op: 'job', jobId: 'x', action: { op: 'feedback', text: 'more' }, stage: 'needs-info' });
    assert.deepStrictEqual(wordsRequest(job, 'changes', 'less'), { op: 'job', jobId: 'x', action: { op: 'feedback', text: 'less' }, stage: 'needs-info' });
    assert.deepStrictEqual(wordsRequest(job, 'reject', 'no'), { op: 'job', jobId: 'x', action: { op: 'reject', reason: 'no' }, stage: 'needs-info' });
    assert.deepStrictEqual(directRequest(job, 'retry'), { op: 'job', jobId: 'x', action: { op: 'retry' }, stage: 'needs-info' });
    assert.partialDeepStrictEqual(directRequest(job, 'stop'), { action: { op: 'stop' } });
    assert.partialDeepStrictEqual(directRequest(job, 'approve-spec'), { action: { op: 'approve-spec' } });
    assert.deepStrictEqual(buttonRequest(job, 'approve-spec'), directRequest(job, 'approve-spec'));
    assert.deepStrictEqual(buttonRequest(job, 'retry'), directRequest(job, 'retry'));
    assert.strictEqual(buttonRequest(job, 'answer'), null);
    assert.strictEqual(buttonRequest(job, 'reject'), null);
  });
  it('finds a job of the state by its id', () => {
    const state = makeState({ jobs: [makeJob({ id: 'a' })] });
    assert.strictEqual(jobById(state, 'a')?.id, 'a');
    assert.strictEqual(jobById(state, 'b'), undefined);
    assert.strictEqual(jobById(state, null), undefined);
  });
});
describe('the count of the tab and the row of the Overview', () => {
  const jobs = [makeJob({ id: 'a', stage: 'needs-info' }), makeJob({ id: 'b', stage: 'pr-ready' }), makeJob({ id: 'c', stage: 'build' })];
  it('count the jobs that need the user and the ones that are ready', () => {
    assert.strictEqual(waitingMeta(makeState({ jobs })), '2');
    assert.strictEqual(overviewLine(makeState({ jobs })), 'Factory: 1 need you, 1 ready');
  });
  it('say nothing for none, for a factory that is off, or while the state is not there', () => {
    assert.strictEqual(waitingMeta(makeState({ jobs: [makeJob()] })), undefined);
    assert.strictEqual(waitingMeta(makeState({ jobs, enabled: false })), undefined);
    assert.strictEqual(waitingMeta(undefined), undefined);
    assert.strictEqual(overviewLine(makeState({ jobs, enabled: false })), null);
    assert.strictEqual(overviewLine(undefined), null);
  });
});
