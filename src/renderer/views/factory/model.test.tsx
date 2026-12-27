// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, test } from 'vitest';
import {
  BOARD_COLUMNS,
  FINAL_STAGES,
  busyKeys,
  canFeedback,
  columnsOf,
  issueKeyOf,
  formatAge,
  formatCost,
  formatTokens,
  isLocalReady,
  jobCostText,
  localMergeHint,
  needsYou,
  queuedNote,
  prReady,
  readyGroupLabel,
  reviewChips,
  stageLabelOf,
  stillWaiting,
  BANNER_LABELS,
  REPORT_SEEN,
  REPORT_TITLE,
  WAITING_TITLE,
  bannerText,
  cardChips,
  cardNotes,
  clipReason,
  factoryCardText,
  issueNumberOf,
  jobOfPr,
  markChipTitle,
  markTitle,
  openJobOf,
  prOfJob,
  rejectedReason,
  reportGroups,
  sourceLine,
  superviseLabel,
  waitingCount,
  NO_JOBS,
} from '../../../../shared/src/factory-board-model';
import { NOW, makeItem, makeJob } from './factory.scenarios';

describe('the board columns', () => {
  test('are in the order of the pipeline', () => {
    expect(BOARD_COLUMNS.map((column) => column.key)).toEqual(['queued', 'intake', 'spec', 'build', 'review', 'pr', 'done']);
  });

  test('columnsOf puts a job in its column, the last updated first, and leaves the inbox out', () => {
    const old = makeJob({ id: 'a', stage: 'build', updatedAt: '2026-12-18T09:00:00.000Z' });
    const fresh = makeJob({ id: 'b', stage: 'gate', updatedAt: '2026-12-18T11:00:00.000Z' });
    const done = makeJob({ id: 'c', stage: 'merged' });
    const waiting = [makeJob({ id: 'd', stage: 'needs-info' }), makeJob({ id: 'e', stage: 'needs-human' })];
    const columns = columnsOf([old, fresh, done, ...waiting]);
    expect(columns).toHaveLength(7);
    expect(columns.find((column) => column.key === 'build')?.jobs.map((job) => job.id)).toEqual(['b', 'a']);
    expect(columns.find((column) => column.key === 'done')?.jobs.map((job) => job.id)).toEqual(['c']);
    expect(columns.flatMap((column) => column.jobs)).toHaveLength(3);
  });
});

describe('needsYou', () => {
  test('keeps needs-info and needs-human, the oldest first', () => {
    const jobs = [makeJob({ id: 'new', stage: 'needs-human', updatedAt: '2026-12-18T11:00:00.000Z' }), makeJob({ id: 'build', stage: 'build' }), makeJob({ id: 'old', stage: 'needs-info', updatedAt: '2026-12-18T08:00:00.000Z' })];
    expect(needsYou(jobs).map((job) => job.id)).toEqual(['old', 'new']);
  });
});

describe('formatCost', () => {
  test('dollars with cents, a floor under a cent, and zero', () => {
    expect(formatCost(0.42)).toBe('$0.42');
    expect(formatCost(12)).toBe('$12.00');
    expect(formatCost(0.004)).toBe('<$0.01');
    expect(formatCost(0)).toBe('$0');
  });
});

describe('formatTokens', () => {
  test('plain below a thousand, then thousands and millions with one decimal that is dropped when it is zero', () => {
    expect([0, 999, 1000, 1200, 12_000, 999_999, 2_500_000, 3_000_000].map(formatTokens)).toEqual(['0', '999', '1k', '1.2k', '12k', '1000k', '2.5M', '3M']);
  });
});

describe('jobCostText', () => {
  const codex = (over = {}) => ({ stage: 'build', provider: 'codex' as const, model: 'm', costUsd: 0, costNotMeasured: true as const, at: '2026-12-18T10:00:00.000Z', ...over });
  const claude = { stage: 'spec', provider: 'claude' as const, model: 'opus', costUsd: 0.5, at: '2026-12-18T10:00:00.000Z' };

  test('is the measured dollars when every run is measured, and a job with no runs says $0 as before', () => {
    expect(jobCostText({ costUsd: 1.5 })).toBe('$1.50');
    expect(jobCostText({ costUsd: 0.5, runs: [claude] })).toBe('$0.50');
    expect(jobCostText({ costUsd: 0, runs: [] })).toBe('$0');
  });

  test('says not measured, with the tokens, when only the runs of a provider that reports no cost cost anything, and never $0 for them', () => {
    expect(jobCostText({ costUsd: 0, runs: [codex()] })).toBe('not measured');
    expect(jobCostText({ costUsd: 0, runs: [codex({ tokens: { input: 1000, output: 100 } }), codex({ tokens: { input: 500, output: 50 } }), codex()] })).toBe('not measured (1.5k in, 150 out)');
  });

  test('adds what was measured to what was not', () => {
    expect(jobCostText({ costUsd: 0.5, runs: [claude, codex({ tokens: { input: 10, output: 5 } })] })).toBe('$0.50 + not measured (10 in, 5 out)');
  });
});

describe('formatAge', () => {
  const ago = (ms: number): string => new Date(NOW - ms).toISOString();
  test('just now, minutes, hours and days', () => {
    expect(formatAge(ago(20_000), NOW)).toBe('just now');
    expect(formatAge(ago(5 * 60_000), NOW)).toBe('5m');
    expect(formatAge(ago(2 * 3_600_000 + 5000), new Date(NOW))).toBe('2h');
    expect(formatAge(ago(3 * 86_400_000), NOW)).toBe('3d');
  });

  test('a date in the future or one that cannot be read is just now', () => {
    expect(formatAge(ago(-60_000), NOW)).toBe('just now');
    expect(formatAge('not a date', NOW)).toBe('just now');
  });
});

describe('reviewChips', () => {
  test('only the routed roles, in the order code, security, ux, ui', () => {
    const job = makeJob({ reviewers: { ui: 'sonnet', code: 'opus', security: 'opus' }, reviews: { code: 'PASS', ui: 'CHANGES' } });
    expect(reviewChips(job)).toEqual([
      { role: 'code', state: 'PASS' },
      { role: 'security', state: 'pending' },
      { role: 'ui', state: 'CHANGES' },
    ]);
    expect(reviewChips(makeJob())).toEqual([]);
  });
});

describe('prReady', () => {
  test('keeps the jobs whose pull request waits, the oldest first', () => {
    const jobs = [makeJob({ id: 'new', stage: 'pr-ready', updatedAt: '2026-12-18T11:00:00.000Z' }), makeJob({ id: 'merging', stage: 'merging' }), makeJob({ id: 'old', stage: 'pr-ready', updatedAt: '2026-12-18T08:00:00.000Z' })];
    expect(prReady(jobs).map((job) => job.id)).toEqual(['old', 'new']);
  });
});

describe('canFeedback', () => {
  test('is for a job that waits for the user and still has its worktree', () => {
    expect(canFeedback(makeJob({ stage: 'pr-ready', worktree: '/wt' }))).toBe(true);
    expect(canFeedback(makeJob({ stage: 'needs-human', worktree: '/wt' }))).toBe(true);
    expect(canFeedback(makeJob({ stage: 'pr-ready' }))).toBe(false);
    expect(canFeedback(makeJob({ stage: 'build', worktree: '/wt' }))).toBe(false);
    expect(canFeedback(makeJob({ stage: 'needs-info', worktree: '/wt' }))).toBe(false);
  });
});

describe('busyKeys', () => {
  test('maps the work item of each job that is not over to its stage; a finished job blocks nothing', () => {
    const jobs = [
      makeJob({ id: 'a', stage: 'build', item: makeItem({ key: 'todo:1' }) }),
      makeJob({ id: 'b', stage: 'needs-info', item: makeItem({ key: 'todo:1' }) }),
      makeJob({ id: 'c', stage: 'pr-ready', item: makeItem({ key: 'plan:x' }) }),
      ...FINAL_STAGES.map((stage) => makeJob({ id: stage, stage, item: makeItem({ key: `issue:${stage}` }) })),
    ];
    expect([...busyKeys(jobs)]).toEqual([
      ['todo:1', 'build'],
      ['plan:x', 'pr-ready'],
    ]);
  });
});

describe('the local merge', () => {
  test('a job is waiting for a merge by hand when it is ready and has no pull request', () => {
    expect(isLocalReady(makeJob({ stage: 'pr-ready' }))).toBe(true);
    expect(isLocalReady(makeJob({ stage: 'pr-ready', pr: { number: 1, url: 'https://example.test/pr/1' } }))).toBe(false);
    expect(isLocalReady(makeJob({ stage: 'build' }))).toBe(false);
  });

  test('says where the branch is and what to run, with the branch the engine gives a job that has none recorded', () => {
    const job = makeJob({ id: '003-x', stage: 'pr-ready', branch: 'job/003-x', baseBranch: 'develop', folder: '/work/app' });
    expect(localMergeHint(job)).toEqual({
      text: 'Branch ready: merge job/003-x into develop yourself (for example git merge job/003-x in the folder); the factory closes the job within 5 minutes after that.',
      command: 'git -C /work/app merge --no-ff job/003-x',
    });
    expect(localMergeHint(makeJob({ id: '004-y', stage: 'pr-ready' })).command).toBe('git -C /work/app merge --no-ff job/004-y');
  });

  test('a ready job with no pull request is called Branch ready; any other keeps the name of its stage', () => {
    expect(stageLabelOf(makeJob({ stage: 'pr-ready' }))).toBe('Branch ready');
    expect(stageLabelOf(makeJob({ stage: 'pr-ready', pr: { number: 1, url: 'https://example.test/pr/1' } }))).toBe('PR ready');
    expect(stageLabelOf(makeJob({ stage: 'merged' }))).toBe('Merged');
  });

  test('a group of ready jobs is of pull requests only when each has one', () => {
    const withPr = makeJob({ stage: 'pr-ready', pr: { number: 1, url: 'https://example.test/pr/1' } });
    expect(readyGroupLabel([withPr])).toBe('Pull requests ready');
    expect(readyGroupLabel([withPr, makeJob({ id: 'b', stage: 'pr-ready' })])).toBe('Ready for you');
  });

  test('the column of ready jobs is Branch ready when all of its jobs wait for a merge by hand, and PR ready otherwise', () => {
    const label = (jobs: ReturnType<typeof makeJob>[]): string | undefined => columnsOf(jobs).find((column) => column.key === 'pr')?.label;
    const withPr = makeJob({ id: 'a', stage: 'pr-ready', pr: { number: 1, url: 'https://example.test/pr/1' } });
    expect(label([])).toBe('PR ready');
    expect(label([makeJob({ id: 'b', stage: 'pr-ready' })])).toBe('Branch ready');
    expect(label([withPr, makeJob({ id: 'b', stage: 'pr-ready' })])).toBe('PR ready');
    expect(label([withPr])).toBe('PR ready');
  });
});

describe('queuedNote', () => {
  const state = (over: { startedToday?: number; running?: number; paused?: boolean; dailyJobs?: number; concurrency?: number }) => ({
    startedToday: over.startedToday ?? 0,
    running: over.running ?? 0,
    paused: over.paused ?? false,
    settings: { dailyJobs: over.dailyJobs ?? 10, concurrency: over.concurrency ?? 3 },
  });
  const queued = makeJob({ stage: 'queued' });

  test('a new queued job says it waits for the daily limit, or for a free slot, and nothing while there is room', () => {
    expect(queuedNote(queued, state({}))).toBeNull();
    expect(queuedNote(queued, state({ startedToday: 10 }))).toBe('Waiting: the daily limit of 10 jobs is reached');
    expect(queuedNote(queued, state({ startedToday: 1, dailyJobs: 1 }))).toBe('Waiting: the daily limit of 1 job is reached');
    expect(queuedNote(queued, state({ running: 3 }))).toBe('Waiting for a free slot: 3 of 3 jobs run');
    expect(queuedNote(queued, state({ running: 1, concurrency: 1 }))).toBe('Waiting for a free slot: 1 of 1 job runs');
  });

  test('the daily limit comes first, a paused project and a job in another stage or one that waits for other jobs say nothing', () => {
    expect(queuedNote(queued, state({ startedToday: 10, running: 3 }))).toBe('Waiting: the daily limit of 10 jobs is reached');
    expect(queuedNote(queued, state({ startedToday: 10, paused: true }))).toBeNull();
    expect(queuedNote(makeJob({ stage: 'build' }), state({ startedToday: 10 }))).toBeNull();
    expect(queuedNote(makeJob({ stage: 'queued', resumeStage: 'build' }), state({ startedToday: 10 }))).toBeNull();
  });
});

describe('a job of the phone, which holds the same facts under other names', () => {
  test('a pull request is its number, a work item its key, a worktree a flag', () => {
    expect(isLocalReady({ stage: 'pr-ready', prNumber: 3 })).toBe(false);
    expect(isLocalReady({ stage: 'pr-ready' })).toBe(true);
    expect(stageLabelOf({ stage: 'pr-ready', prNumber: 3 })).toBe('PR ready');
    expect(
      readyGroupLabel([
        { stage: 'pr-ready', prNumber: 3 },
        { stage: 'pr-ready', pr: {} },
      ]),
    ).toBe('Pull requests ready');
    expect(busyKeys([{ stage: 'build', itemKey: 'todo:1' }, { stage: 'build', item: { key: 'todo:2' } }, { stage: 'merged', itemKey: 'todo:3' }, { stage: 'queued' }])).toEqual(
      new Map([
        ['todo:1', 'build'],
        ['todo:2', 'build'],
      ]),
    );
    expect(canFeedback({ stage: 'pr-ready', hasWorktree: true })).toBe(true);
    expect(canFeedback({ stage: 'pr-ready', hasWorktree: false })).toBe(false);
    expect(canFeedback({ stage: 'build', hasWorktree: true })).toBe(false);
    expect(reviewChips({ reviews: { code: 'PASS' } })).toEqual([]);
    expect(reviewChips({ reviewers: { code: 'opus', ui: 'sonnet' }, reviews: { code: 'PASS' } })).toEqual([
      { role: 'code', state: 'PASS' },
      { role: 'ui', state: 'pending' },
    ]);
  });

  test('the hint for a branch that waits for a merge by hand works without the folder or the base branch', () => {
    expect(localMergeHint({ id: '1-a', branch: 'job/1-a', baseBranch: 'main', folder: '/r' })).toEqual({
      text: 'Branch ready: merge job/1-a into main yourself (for example git merge job/1-a in the folder); the factory closes the job within 5 minutes after that.',
      command: 'git -C /r merge --no-ff job/1-a',
    });
    expect(localMergeHint({ id: '1-a' })).toEqual({
      text: 'Branch ready: merge job/1-a into its base branch yourself (for example git merge job/1-a in the folder); the factory closes the job within 5 minutes after that.',
      command: 'git merge --no-ff job/1-a',
    });
  });

  test('a report keeps the jobs that still wait, and the ones the page does not know', () => {
    const jobs = [makeJob({ id: 'a', stage: 'needs-info' }), makeJob({ id: 'b', stage: 'build' })];
    expect(stillWaiting([{ jobId: 'a' }, { jobId: 'b' }, { jobId: 'gone' }], jobs)).toEqual([{ jobId: 'a' }, { jobId: 'gone' }]);
  });

  test('the key of an issue is offered while the factory is on, reads that repository, and has no open job', () => {
    const factory = (over: object = {}) => ({ enabled: true, defaultFolder: '/r', jobs: [], ...over });
    expect(issueKeyOf(factory(), '/r', 7)).toBe('issue:7');
    expect(issueKeyOf(null, '/r', 7)).toBeNull();
    expect(issueKeyOf(factory({ enabled: false }), '/r', 7)).toBeNull();
    expect(issueKeyOf(factory({ defaultFolder: '/other' }), '/r', 7)).toBeNull();
    expect(issueKeyOf(factory({ jobs: [{ stage: 'build', itemKey: 'issue:7' }] }), '/r', 7)).toBeNull();
    expect(issueKeyOf(factory({ jobs: [{ stage: 'merged', itemKey: 'issue:7' }] }), '/r', 7)).toBe('issue:7');
  });
});

describe('the count of the tab and the card of the Overview', () => {
  const jobs = [makeJob({ id: 'a', stage: 'needs-info' }), makeJob({ id: 'b', stage: 'pr-ready' }), makeJob({ id: 'c', stage: 'pr-ready' }), makeJob({ id: 'd', stage: 'build' })];

  test('count the jobs that need the user and the ones that are ready', () => {
    expect(waitingCount(jobs)).toBe(3);
    expect(waitingCount([])).toBe(0);
    expect(factoryCardText(jobs)).toBe('Factory: 1 need you, 2 ready');
    expect(WAITING_TITLE).toBe('Jobs that need you');
    expect(NO_JOBS).toBe('No jobs yet. Choose work with Run the queue.');
  });
});

describe('the mark of a work item', () => {
  const jobs = [makeJob({ id: 'a', stage: 'merged', item: makeItem({ key: 'todo:1' }) }), makeJob({ id: 'b', stage: 'build', item: makeItem({ key: 'todo:1' }) }), { stage: 'spec' as const, itemKey: 'plan:7' }];

  test('finds the job that works on it, in either shape of a job', () => {
    expect(openJobOf(jobs, 'todo:1')).toBe(jobs[1]);
    expect(openJobOf(jobs, 'plan:7')).toBe(jobs[2]);
    expect(openJobOf(jobs, 'todo:9')).toBeUndefined();
    expect(openJobOf(jobs.slice(0, 1), 'todo:1')).toBeUndefined();
  });

  test('has its titles', () => {
    expect(markChipTitle('Build')).toBe('The factory works on this: Build');
    expect(markTitle(true)).toBe('Marked for the factory');
    expect(markTitle(false)).toBe('Mark for the factory');
  });
});

describe('the pull request of a job', () => {
  test('is read in either shape', () => {
    expect(prOfJob({ pr: { number: 4, url: 'u' } })).toEqual({ number: 4, url: 'u' });
    expect(prOfJob({ prNumber: 5, prUrl: 'v' })).toEqual({ number: 5, url: 'v' });
    expect(prOfJob({ prNumber: 5 })).toEqual({ number: 5 });
    expect(prOfJob({})).toBeUndefined();
  });

  test('is matched by its number and its folder or address', () => {
    const jobs = [makeJob({ id: 'a', pr: { number: 4, url: 'https://x/pull/4' }, folder: '/work/app' }), { id: 'b', stage: 'pr-ready' as const, prNumber: 4, prUrl: 'https://y/pull/4', folder: '/other' }, { id: 'c', stage: 'pr-ready' as const, prNumber: 6 }];
    expect(jobOfPr(jobs, { repoPath: '/work/app', pr: { number: 4 } })?.id).toBe('a');
    expect(jobOfPr(jobs, { repoPath: '/nowhere', pr: { number: 4, url: 'https://y/pull/4' } })?.id).toBe('b');
    expect(jobOfPr(jobs, { repoPath: '/nowhere', pr: { number: 4 } })).toBeUndefined();
    expect(jobOfPr(jobs, { repoPath: '/work/app', pr: { number: 9 } })).toBeUndefined();
    expect(jobOfPr(jobs, { repoPath: '/work/app', pr: { number: 6 } })).toBeUndefined();
  });

  test('has the words of the banner', () => {
    expect(bannerText('Export CSV')).toBe('Made by the factory for Export CSV');
    expect(BANNER_LABELS).toEqual({ open: 'Open the job', feedback: 'Send feedback', reject: 'Reject' });
  });
});

describe('the lines of a card', () => {
  test('name the source, with the number of an issue', () => {
    expect(sourceLine('plan', '3')).toBe('Plan');
    expect(sourceLine('issue', '12')).toBe('Issue #12');
    expect(sourceLine('issue', undefined)).toBe('Issue');
    expect(issueNumberOf('issue:12')).toBe('12');
    expect(issueNumberOf('todo:12')).toBeUndefined();
    expect(issueNumberOf(undefined)).toBeUndefined();
  });

  test('say the risk and the round, when there are any', () => {
    expect(cardNotes({ risk: 'high', round: 2, roundLimit: 3 })).toEqual({ risk: 'Risk high', round: 'Round 2/3' });
    expect(cardNotes({ round: 0, roundLimit: 3 })).toEqual({ risk: null, round: null });
  });

  test('list the gate and the reviewers', () => {
    expect(cardChips({ reviews: {} })).toEqual([]);
    expect(cardChips({ gate: 'FAIL', reviewers: { code: 'opus', ux: 'opus' }, reviews: { code: 'PASS' } })).toEqual([
      { key: 'gate', text: 'Gate FAIL', tone: 'fail', kind: 'gate' },
      { key: 'code', text: 'code PASS', tone: 'pass', kind: 'review' },
      { key: 'ux', text: 'ux pending', tone: 'pending', kind: 'review' },
    ]);
  });

  test('clip the reason of a rejection to one line', () => {
    expect(clipReason('  a\n  b  ')).toBe('a b');
    expect(clipReason('x'.repeat(150))).toBe(`${'x'.repeat(99)}…`);
    expect(rejectedReason({ stage: 'rejected', question: 'No' })).toBe('No');
    expect(rejectedReason({ stage: 'rejected' })).toBeNull();
    expect(rejectedReason({ stage: 'build', question: 'No' })).toBeNull();
  });
});

describe('the report of what happened while the user was away', () => {
  const report = {
    since: 's',
    merged: [{ jobId: 'm', title: 'Merged one' }],
    prReady: [{ jobId: 'r', title: 'Ready one' }],
    needsYou: [
      { jobId: 'n', title: 'Asks' },
      { jobId: 'gone', title: 'Answered' },
    ],
    stopped: [{ jobId: 's', title: 'Stopped one', why: 'quota' }],
    decided: [{ jobId: 'd', title: 'Decided one', decision: 'went on' }],
  };

  test('is in groups, the ready one named by the jobs and the waiting ones only while they wait', () => {
    const jobs = [makeJob({ id: 'r', stage: 'pr-ready', pr: { number: 1, url: 'u' } }), makeJob({ id: 'n', stage: 'needs-info' }), makeJob({ id: 'gone', stage: 'build' })];
    expect(reportGroups(report, jobs).map((group) => [group.label, group.rows.map((row) => row.jobId)])).toEqual([
      ['Merged', ['m']],
      ['Pull requests ready', ['r']],
      ['Needs you', ['n']],
      ['Stopped', ['s']],
      ['Decided alone', ['d']],
    ]);
    expect(reportGroups(report, jobs)[3]?.rows[0]?.note).toBe('quota');
  });

  test('says what went on by itself, and what the last jobs took without a count of its rows', () => {
    const groups = reportGroups(
      {
        ...report,
        recovered: [{ jobId: 'w', title: 'Went on', why: 'Ran the stage again: it timed out' }],
        measures: { jobs: 4, rounds: 1.5, interventions: 0.25, costUsd: 2 },
      },
      [],
    );
    expect(groups.slice(-2).map(({ label, uncounted }) => [label, uncounted])).toEqual([
      ['Went on by itself', undefined],
      ['Last 30 days', true],
    ]);
    expect(groups.at(-2)?.rows[0]?.note).toBe('Ran the stage again: it timed out');
    expect(groups.at(-1)?.rows.map(({ title, note }) => `${title}: ${note ?? ''}`)).toEqual(['Jobs that ended: 4', 'Rounds for each: 1.5', 'Times you stepped in, for each: 0.3', 'Cost of each: $2.00']);
    expect(reportGroups({ ...report, measures: { jobs: 1, rounds: 1, interventions: 0 } }, []).at(-1)?.rows).toHaveLength(3);
  });

  test('leaves out a group with no row, and calls a ready job with no pull request by its own name', () => {
    const jobs = [makeJob({ id: 'r', stage: 'pr-ready' })];
    expect(reportGroups({ ...report, merged: [], stopped: [], decided: [], needsYou: [] }, jobs).map((group) => group.label)).toEqual(['Ready for you']);
  });

  test('has its words and the step down of a project that merges alone', () => {
    expect([REPORT_TITLE, REPORT_SEEN]).toEqual(['While you were away', 'Got it']);
    expect(superviseLabel('merge')).toBe('Switch to L2 To the pull request');
    expect(superviseLabel('pr')).toBeNull();
  });
});
