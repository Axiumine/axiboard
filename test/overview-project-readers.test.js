// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Overview reads of the project itself (src/main/overview/readers): its plan with who closed what, the sessions
// started from it, its tasks, schedules and processes, its merge queue and its software factory. Each asks the handler the
// tab asks, which these tests stand in for.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const reader = (name) => require(paths.file(`src/main/overview/readers/${name}`));
const { planReader } = reader('plan');
const { planSessionsReader } = reader('plan-sessions');
const { processesReader, schedulesReader, tasksReader } = reader('project');
const { queueReader } = reader('queue');
const { factoryReader } = reader('factory');

const NOW = new Date(2026, 11, 24, 15).getTime(); // a Thursday
const iso = (...when) => new Date(...when).toISOString();
/** Reads with these answers for the channels; `asked` has what was asked. */
function readWith(source, answers, { now = NOW, ...tools } = {}) {
  const asked = [];
  const ask = async (channel, ...args) => {
    asked.push([channel, ...args]);
    return answers[channel];
  };
  const found = source.read({ id: 'p1', name: 'One', root: '/work/one', folders: ['/work/api', '/work/one'] }, { ask, now: () => now, ...tools });
  return found.then((answer) => ({ ...answer, asked }));
}

const item = (id, about = {}) => ({ id, text: `Item ${id}`, done: false, ...about });
const phase = (id, items, about = {}) => ({ id, title: `Phase ${id}`, items, ...about });

test('the plan: who closed what, by name, the weeks to count it by, and since when there are dates', async () => {
  const plan = { phases: [phase('a', [item('1', { doneBy: 's1' }), item('2', { doneBy: 's2' }), item('3', { doneBy: 'gone' }), item('4')], { doneBy: 'factory' }), phase('b', [item('5', { doneBy: 'client:7' }), item('6', { doneBy: 's1' })])] };
  const deps = { sessions: { isSession: (id) => id !== 'gone', titleOf: (id) => ({ s1: 'Fix the list' })[id] ?? '' }, clientName: (id) => (id === 'client:7' ? 'Helper' : null) };
  const { value, asked } = await readWith(planReader(deps), { 'get-project-plan': { plan, todos: [], datesSince: iso(2026, 11, 3, 9) } });
  assert.deepEqual(asked, [['get-project-plan', 'p1', { archive: true }]]);
  assert.equal(value.plan, plan);
  assert.deepEqual(value.closers, { factory: 'Factory', s1: 'Fix the list', s2: 'New session', gone: 'a session now gone', 'client:7': 'Helper' });
  assert.deepEqual(value.since, { at: new Date(2026, 11, 3, 9).getTime(), day: 'Dec 3' });
  assert.equal(value.weeks.length, 9);
  assert.deepEqual(
    value.weeks.slice(-3),
    [
      [2026, 11, 14, 'Dec'],
      [2026, 11, 21, 'Dec'],
      [2026, 11, 28, 'Dec'],
    ].map(([year, month, day, name]) => ({ at: new Date(year, month, day).getTime(), day, month: name })),
  );
  assert.deepEqual(
    (await readWith(planReader(deps), { 'get-project-plan': { plan: { phases: [] } } }, { now: new Date(2026, 0, 4, 23, 59).getTime() })).value.weeks.slice(-2).map(({ day, month }) => [day, month]),
    [
      [29, 'Dec'],
      [5, 'Jan'],
    ],
    'a Sunday is of the week before, and a week may be of two years',
  );
  assert.equal((await readWith(planReader(deps), { 'get-project-plan': { plan: { phases: [] } } })).value.since, null);
});

const AWAITING = { since: 1, until: 2, for: [] };

test('the sessions started from the plan: each once, by its last link, with the text the item has now', async () => {
  const plan = { phases: [phase('a', [item('1'), item('2')])] };
  const link = (sessionId, about, day) => ({ sessionId, kind: 'started', file: 'plan', itemText: '', at: iso(2026, 11, day), ...about });
  const links = [
    link('first', { entryId: '1', itemText: 'As it was called' }, 1),
    link('first', { entryId: 'a' }, 2),
    link('old-id', { entryId: 'gone', itemText: 'Item 1' }, 3),
    link('by-text', { itemText: 'Item 2' }, 4),
    link('no-text', { itemText: 'Not there' }, 5),
    link('archived', { entryId: '1' }, 6),
    link('no-session', { entryId: '1' }, 7),
    link('noted', { entryId: '1', kind: 'noted' }, 8),
    link('todo', { entryId: '1', file: 'todos' }, 9),
    link('ended', { entryId: '2' }, 10),
  ];
  const state = (sessionId, about) => ({ sessionId, busy: false, subagents: false, exited: false, attention: false, ...about });
  const answers = {
    'get-project-plan': { plan, links },
    'get-confirmations': [],
    'get-open-questions': [{ sessionId: 'by-text', callId: 'c', text: 'Red?' }],
    'get-session-states': [state('first', { subagents: true }), state('new-id', { awaiting: AWAITING }), state('by-text', { busy: true, awaiting: AWAITING }), state('ended', { exited: true })],
  };
  const sessions = { isSession: (id) => id !== 'no-session', idNow: (id) => (id === 'old-id' ? 'new-id' : id), titleOf: (id) => `Title ${id}` };
  const source = planSessionsReader({ pendingDiffs: () => [], sessions, isArchived: (id) => id === 'archived' });
  const { value } = await readWith(source, answers);
  assert.deepEqual(
    value.sessions.map((one) => [one.sessionId, one.state, one.item, one.isAwaiting]),
    [
      ['first', 'working', 'Phase a', undefined],
      ['ended', 'closed', 'Item 2', undefined],
      ['no-text', 'closed', null, undefined],
      ['by-text', 'waiting', 'Item 2', undefined],
      ['new-id', 'open', null, true],
    ],
  );
  assert.deepEqual([value.total, value.sessions[0].title, value.sessions[0].startedAt], [5, 'Title first', new Date(2026, 11, 2).getTime()]);
  assert.deepEqual((await readWith(source, { ...answers, 'get-project-plan': { plan } })).value, { sessions: [], total: 0 });
  answers['get-project-plan'].links = Array.from({ length: 60 }, (_, i) => link(`s${i}`, { entryId: '1' }, 1));
  const many = (await readWith(source, answers)).value;
  assert.deepEqual([many.sessions.length, many.total], [50, 60]);
});

test('the tasks of every folder, one that never ran, one that cannot, and a folder whose list failed', async () => {
  const run = { state: 'running', startedAt: 5, endedAt: null, exitCode: null, stopRequested: true };
  const answers = {
    'list-tasks-for-projects': {
      '/work/one': {
        tasks: [
          { label: 'dev', run, supported: true },
          { label: 'watch', run: null, supported: false, error: 'It needs a shell' },
        ],
      },
      '/work/api': { tasks: [{ label: 'test', run: null, supported: false }], error: 'tasks.json cannot be read' },
    },
  };
  const { value, asked } = await readWith(tasksReader, answers);
  assert.deepEqual(asked, [['list-tasks-for-projects', ['/work/one', '/work/api']]]);
  const idle = { state: 'idle', startedAt: null, endedAt: null, exitCode: null, isStopping: false };
  assert.deepEqual(value, {
    tasks: [
      { folder: '/work/one', name: 'dev', state: 'running', startedAt: 5, endedAt: null, exitCode: null, isStopping: true },
      { folder: '/work/one', name: 'watch', ...idle, cannotRun: 'It needs a shell' },
      { folder: '/work/api', name: 'test', ...idle, cannotRun: 'Axiboard cannot run it' },
    ],
    unread: [{ folder: '/work/api', message: 'tasks.json cannot be read' }],
  });
});

test('the schedules of the project: when each is due, why it is held back, and why it did not start', async () => {
  const daily = { projectId: 'p1', every: 'day', time: '09:00', lastRunAt: null, lastSessionId: null };
  const token = `ghp_${'a1B2'.repeat(9)}`;
  const all = [
    { ...daily, id: '1', name: 'Morning', lastRunAt: iso(2026, 11, 24, 9), lastSessionId: 's1', skips: [{ at: iso(2026, 11, 23, 9), text: 'Older than the last run' }] },
    { ...daily, id: '2', name: 'Off', reason: 'off', lastRunAt: iso(2026, 11, 20, 9), lastSessionId: 'gone', skips: [{ at: iso(2026, 11, 24, 9), text: `The check said ${token}` }] },
    { ...daily, id: '3', name: 'Once', every: 'once', runAt: iso(2026, 11, 25, 9), skips: [{ at: iso(2026, 11, 24), text: 'No change' }] },
    { ...daily, id: '4', name: 'Done', every: 'once', runAt: iso(2026, 11, 20, 9), lastRunAt: iso(2026, 11, 20, 9) },
    { ...daily, id: '5', name: 'Missed', every: 'once', runAt: iso(2026, 11, 20, 9), skips: [{ at: 5 }] },
    { ...daily, id: '6', name: 'Other', projectId: 'p2' },
  ];
  const source = schedulesReader({ pausedReason: ({ reason }) => reason ?? null, isKnown: (id) => id === 's1' });
  const { schedules } = (await readWith(source, { 'list-schedules': all })).value;
  assert.deepEqual(
    schedules.map(({ id, paused, lastSessionId }) => [id, paused, lastSessionId]),
    [
      ['1', null, 's1'],
      ['2', 'off', null],
      ['3', null, null],
      ['4', 'over', null],
      ['5', 'missed', null],
    ],
  );
  assert.deepEqual([schedules[0].skipped, schedules[2].skipped, schedules[4].skipped], [null, 'No change', null]);
  assert.ok(schedules[1].skipped.startsWith('The check said ') && !schedules[1].skipped.includes(token), 'what a check printed is masked');
  assert.equal(schedules[2].nextAt, new Date(2026, 11, 25, 9).getTime());
  await assert.rejects(readWith(source, { 'list-schedules': null }), { message: 'The computer did not list the schedules.' });
});

test("the memory of the project's sessions, by the last measurement of the status bar", async () => {
  const owner = (kind, id, type = 'cli') => ({ kind, id, type, rssBytes: 10, cpu: 1 });
  const source = processesReader({ titleOf: (id) => (id === 's1' ? 'Mine' : '') });
  const { value, asked } = await readWith(source, { 'get-process-usage': { owners: [owner('session', 's1'), owner('session', 't1', 'terminal'), owner('session', 'new'), owner('session', 'other'), owner('app', 's1')] } }, { sessionIds: () => new Set(['s1', 't1', 'new']) });
  assert.deepEqual(
    value.sessions.map(({ session }) => session),
    ['Mine', 'Terminal', ''],
  );
  assert.deepEqual(value.sessions[0], { sessionId: 's1', session: 'Mine', bytes: 10, cpu: 1 });
  assert.deepEqual(asked, [['get-process-usage', 20_000]]);
});

test('the merge queue: off, not possible, not read yet, and with the names of its sessions', async () => {
  const source = queueReader({ titleOf: (id) => (id === 's1' ? 'Fix it' : '') });
  const state = { unsupported: null, enabled: true, target: 'main', problem: null, repository: '/work/one', items: [{ sessionId: 's1' }, { sessionId: 's2' }, {}, { sessionId: 's1' }] };
  const answerOf = async (about) => {
    const { asked, ...answer } = await readWith(source, { 'get-merge-queue': { ...state, ...about } });
    return [answer, asked.length][0];
  };
  assert.deepEqual(await answerOf({ unsupported: 'Not on Windows' }), { off: 'Not on Windows' });
  assert.deepEqual(await answerOf({ enabled: false }), { off: 'The merge queue is off for this project', act: { label: 'Turn on', action: { op: 'turn-on', what: 'queue' } } });
  await assert.rejects(answerOf({ target: null, problem: 'No such branch' }), { message: 'No such branch' });
  assert.deepEqual((await answerOf({})).value, { ...state, repository: 'one', titles: { s1: 'Fix it' } });
  assert.deepEqual((await answerOf({ target: null, repository: null })).value.repository, null, 'one about to be read is no error');
});

const job = (id, stage, about = {}) => ({
  id,
  projectId: 'p1',
  seq: 1,
  item: { key: id, source: 'todo', title: `Job ${id}` },
  stage,
  level: 'pr',
  round: 0,
  roundLimit: 3,
  reviews: {},
  costUsd: 0,
  createdAt: iso(2026, 11, 24, 8),
  updatedAt: iso(2026, 11, 24, 10),
  active: true,
  folder: '/work/one',
  ...about,
});
const settings = { enabled: true, level: 'pr', autonomy: 'pr', autopilot: true, concurrency: 1, dailyJobs: 5, rules: { dayBudgetUsd: 10 } };
const factory = (jobs, about = {}) => ({ projectId: 'p1', settings, paused: false, jobs, marks: [], quota: null, running: 1, startedToday: 2, spentToday: 3, ...about });

test('the software factory: nothing is asked while it is off', async () => {
  const { asked, ...answer } = await readWith(factoryReader({ isOn: () => false }), {});
  assert.deepEqual([asked, answer], [[], { off: 'The software factory is off for this project', act: { label: 'Turn on', action: { op: 'turn-on', what: 'factory' } } }]);
});

test('the software factory: the board, the open jobs, the ended ones, and what today spent', async () => {
  const stageAt = (stage, startedAt) => ({ stage, startedAt });
  const run = (at, costNotMeasured) => ({ stage: 'build', provider: 'opencode', model: 'x', costUsd: 0, at, ...(costNotMeasured && { costNotMeasured }) });
  const jobs = [
    job('build', 'build', { stages: [stageAt('spec', iso(2026, 11, 24, 8)), stageAt('build', iso(2026, 11, 24, 9))], runs: [run(iso(2026, 11, 24, 1), true), run(iso(2026, 11, 23, 23), true), run(iso(2026, 11, 24, 2))] }),
    job('asks', 'needs-info', { question: '# Which one?\n\n**Red** or blue?', stages: [stageAt('build', iso(2026, 11, 24, 9))] }),
    job('failed', 'needs-human', { error: 'It failed', stages: [stageAt('needs-human', 'no date')] }),
    job('old', 'merged', { endedAt: iso(2026, 11, 20), prNumber: 4, pr: { number: 4, url: 'https://example.com/pull/4' } }),
    job('last', 'stopped', { endedAt: null }),
    job('no', 'rejected', { endedAt: 'no date', folder: undefined }),
  ];
  const source = factoryReader({ isOn: () => true });
  const { value } = await readWith(source, { 'get-factory-state': factory(jobs) });
  assert.deepEqual(
    value.jobs.map(({ id, isRunning, since, asks, hasUnmeasured }) => [id, isRunning, since, asks, hasUnmeasured]),
    [
      ['build', true, new Date(2026, 11, 24, 9).getTime(), '', true],
      ['asks', false, null, 'Which one?\nRed or blue?', false],
      ['failed', false, null, 'It failed', false],
    ],
  );
  assert.deepEqual(
    value.ended.map(({ id, at }) => [id, at]),
    [
      ['last', new Date(2026, 11, 24, 10).getTime()],
      ['old', new Date(2026, 11, 20).getTime()],
      ['no', 0],
    ],
  );
  assert.equal(value.ended[1].prNumber, 4);
  assert.equal('folder' in value.ended[2], false);
  assert.equal(
    value.board.reduce((sum, { count }) => sum + count, 0),
    4,
    'a rejected and a stopped one are in no column of the board',
  );
  assert.deepEqual(value.today, { started: 2, most: 5, until: new Date(2026, 11, 25).getTime(), spending: { usd: 3, cap: 10, unmeasured: 1 } });
  assert.deepEqual([value.report, value.paused, value.running, value.concurrency, 'pausedWhy' in value, 'waitingFor' in value], [null, false, 1, 1, false, false]);
  const many = (await readWith(source, { 'get-factory-state': factory(Array.from({ length: 60 }, (_, i) => job(`m${i}`, 'merged', { endedAt: iso(2026, 11, 20) }))) })).value;
  assert.equal(many.ended.length, 50);
  assert.equal(Math.max(...many.board.map(({ first }) => first.length)), 12);
});

test('the software factory: what was written in its report is one line, with no path of the computer', async () => {
  const row = (about) => ({ id: 'j', title: 'Job', ...about });
  const report = { since: 's', merged: [], prReady: [], needsYou: [], stopped: [row({ why: 'It **failed**\nin a way' })], decided: [row({ decision: 'Use\n\nthat one' })] };
  const state = factory([], { report, waitingFor: 'resources', resources: { load: 1, cpus: 2, freeMb: 3 }, spentToday: undefined, settings: { ...settings, pausedWhy: 'The budget\nis used up' } });
  const { value } = await readWith(factoryReader({ isOn: () => true }), { 'get-factory-state': state });
  assert.deepEqual([value.report.stopped[0].why, value.report.decided[0].decision, 'recovered' in value.report], ['It failed in a way', 'Use that one', false]);
  assert.deepEqual([value.waitingFor, value.resources, value.today.spending, value.pausedWhy], ['resources', state.resources, null, 'The budget is used up']);
  report.recovered = [row({ why: 'It **stopped**\nand went on' })];
  assert.equal((await readWith(factoryReader({ isOn: () => true }), { 'get-factory-state': state })).value.report.recovered[0].why, 'It stopped and went on');
});
