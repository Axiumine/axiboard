// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The widgets of the software factory (shared/src/overview/widgets/factory.ts): its jobs in one line and by stage, what
// it needs, what runs, how it goes on, and what it did since the user last looked.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { autonomyInfo, REASON_LABELS } = require('../shared/src/factory-labels');
const { STAGE_LABELS } = require('../shared/src/factory-stage-labels');
const { isPullOf } = require('../shared/src/overview/widgets/factory');
const { ago, factoryOf, HOUR, jobOf, NOW, rowsOf, SHOP, viewIn, without, wrongStates } = require('../testing/overview-rig');

const FACTORY = { op: 'open-tab', tab: 'factory' };
const openJob = (jobId, at) => ({ op: 'open-job', jobId, ...(at && { at }) });
const inFactory = (id, jobs, rest) => viewIn(id, { factory: factoryOf(jobs, rest) });
const column = (key, count, ...first) => ({ key, label: key, count, first: first.map((id) => ({ id, title: `Job ${id}` })) });
const ready = (id, rest = {}) => jobOf(id, { stage: 'pr-ready', prNumber: 12, ...rest });
const branch = (id) => ready(id, { prNumber: undefined });
const asks = (id, rest = {}) => jobOf(id, { stage: 'needs-info', ...rest });
const stopped = (id, humanReason, rest = {}) => jobOf(id, { stage: 'needs-human', ...(humanReason && { humanReason }), ...rest });

test('all of them say when they are being read, off or failed', () => {
  const entry = { jobId: 'a', title: 'Job a' };
  const factory = factoryOf([jobOf('a', { isRunning: true }), asks('b')], { board: [column('build', 1, 'a')], report: { since: ago(HOUR), merged: [entry], prReady: [], needsYou: [], stopped: [], decided: [] } });
  for (const id of ['factory', 'board', 'fneeds', 'fjobs', 'fmode', 'freport']) assert.deepEqual(wrongStates(id, { factory }), []);
});

test('with no jobs each says so', () => {
  for (const [id, text] of [
    ['factory', 'No jobs'],
    ['board', 'No jobs yet'],
    ['fneeds', 'The factory needs nothing'],
    ['fjobs', 'No jobs running'],
    ['freport', 'Nothing new since your last look'],
  ]) {
    assert.deepEqual(inFactory(id, [], { board: [column('queued', 0)] }), { state: 'empty', text });
  }
});

test('the factory in one line says who needs the user and what is ready', () => {
  const lineOf = (jobs, rest) => {
    const [row] = rowsOf(inFactory('factory', jobs, rest));
    assert.deepEqual(row.open, FACTORY);
    return without(row, 'key', 'icon', 'open');
  };
  for (const [jobs, rest, row] of [
    [[jobOf('a')], { running: 1 }, { text: 'Nothing needs you', detail: '1 running' }],
    [[], { board: [column('done', 3)] }, { text: 'Nothing needs you' }],
    [[asks('a')], {}, { text: '1 job needs you', tone: 'warn' }],
    [[asks('a'), stopped('b', 'gate'), ready('c')], {}, { text: '2 jobs need you · 1 PR ready', tone: 'warn' }],
    [[ready('a'), ready('b')], {}, { text: '2 PRs ready', tone: 'good' }],
    [[branch('a')], {}, { text: '1 branch ready', tone: 'good' }],
    [[branch('a'), branch('b')], {}, { text: '2 branches ready', tone: 'good' }],
    [[branch('a'), ready('b')], {}, { text: '2 ready for you', tone: 'good' }],
  ])
    assert.deepEqual(lineOf(jobs, rest), row);
});

test('the board counts the jobs of each column with the first of them; those that wait for the user are apart', () => {
  const view = inFactory('board', [asks('x')], { running: 2, board: [column('intake', 0), column('build', 12, 'a', 'b')] });
  assert.deepEqual(view, {
    state: 'ready',
    count: '2 running · 1 needs you',
    body: {
      kind: 'figures',
      figures: [
        { key: 'intake', value: '0', label: 'intake', open: FACTORY },
        {
          key: 'build',
          value: '12',
          label: 'build',
          open: FACTORY,
          items: [
            { key: 'a', text: 'Job a', open: openJob('a') },
            { key: 'b', text: 'Job b', open: openJob('b') },
          ],
        },
      ],
    },
  });
  assert.equal(inFactory('board', [asks('x'), asks('y')]).count, '0 running · 2 need you');
  assert.equal(inFactory('board', [], { board: [column('build', 1)] }).count, '0 running');
});

test('every reason a job stops for has its words and its button', () => {
  const needOf = (job) => {
    const [
      {
        icon,
        tone,
        detail,
        buttons: [button],
        lines,
      },
    ] = rowsOf(inFactory('fneeds', [job]));
    return [icon, tone, detail, button.label, button.action, lines];
  };
  const open = openJob('a');
  assert.deepEqual(needOf(asks('a', { asks: 'Which tax?' })), ['question', 'warn', 'Which tax?', 'Answer', openJob('a', 'answer'), 3]);
  assert.deepEqual(needOf(asks('a')), ['question', 'warn', 'It has a question for you', 'Answer', openJob('a', 'answer'), 3]);
  assert.deepEqual(needOf(stopped('a', 'spec-review')), ['note', 'warn', 'The spec waits for your approval', 'Read spec', openJob('a', 'spec'), undefined]);
  for (const reason of Object.keys(REASON_LABELS).filter((one) => one !== 'spec-review')) {
    assert.deepEqual(needOf(stopped('a', reason)), ['cross', 'bad', REASON_LABELS[reason], 'Open', open, 3], reason);
  }
  assert.equal(needOf(stopped('a', 'gate', { asks: '2 tests fail' }))[2], 'The checks still fail: 2 tests fail');
  // One of a newer computer is told as it is.
  assert.deepEqual(needOf(stopped('a', 'new-reason')).slice(2, 5), ['new-reason', 'Open', open]);
  assert.equal(needOf(stopped('a'))[2], 'It needs you');
  assert.deepEqual(needOf(ready('a')), ['pull', 'good', 'Pull request ready · $1.50', 'Open PR', { op: 'open-pull-request', repoPath: SHOP, number: 12 }, undefined]);
  assert.deepEqual(needOf(ready('a', { folder: undefined, hasUnmeasured: true })), ['branch', 'good', 'Branch ready · $1.50 + not measured', 'Open', open, undefined]);
  assert.equal(needOf(ready('a', { prNumber: undefined, costUsd: 0, hasUnmeasured: true }))[2], 'Branch ready · not measured');
});

test('what the factory needs stands with the questions first, then what is ready, the oldest first', () => {
  const view = inFactory('fneeds', [ready('r'), jobOf('runs'), asks('new'), stopped('old', 'gate', { updatedAt: ago(9 * HOUR), since: null })]);
  assert.deepEqual(
    rowsOf(view).map(({ key, meta, open }) => [key, meta, open.jobId]),
    [
      ['old', undefined, 'old'],
      ['new', '1h', 'new'],
      ['r', '1h', 'r'],
    ],
  );
  assert.equal(view.count, '3');
});

test('a job that runs says its stage, since when and what it cost; one that waits says for what', () => {
  const rowIn = (rest, source) => without(rowsOf(inFactory('fjobs', [jobOf('a', { isRunning: true, ...rest })], source))[0], 'key', 'text', 'open');
  assert.deepEqual(rowIn({}), { icon: 'play', tone: 'busy', state: `${STAGE_LABELS.build} · 1h · $1.50` });
  assert.deepEqual(rowIn({ since: null, hasUnmeasured: true, costUsd: 0 }), { icon: 'play', tone: 'busy', state: `${STAGE_LABELS.build} · not measured` });
  assert.deepEqual(rowIn({ active: false, waitsFor: 'checks' }), { icon: 'clock', tone: 'neutral', detail: 'Waiting for the checks of the pull request', lines: 1, state: `${STAGE_LABELS.build} · 1h · $1.50` });
  assert.equal(rowIn({ active: false, stage: 'queued' }, { running: 3 }).detail, 'Waiting for a free slot: 3 of 3 jobs run');
  const view = inFactory('fjobs', [jobOf('a', { isRunning: true }), jobOf('b')]);
  assert.deepEqual([rowsOf(view).map(({ key }) => key), view.count, rowsOf(view)[0].open], [['a'], '1', openJob('a')]);
});

test('how the factory goes on: what holds it, what it did today, and how far it goes alone', () => {
  const rowsWith = (rest) => rowsOf(inFactory('fmode', [], rest));
  const { code, name, description } = autonomyInfo('assisted');
  const pause = { label: 'Pause', action: { op: 'factory', do: 'pause' } };
  assert.deepEqual(rowsWith({}), [
    { key: 'state', icon: 'play', tone: 'neutral', text: 'Idle', buttons: [pause] },
    { key: 'today', icon: 'job', text: '2 of 8 jobs today', share: 0.25, open: FACTORY },
    { key: 'level', icon: 'shield', text: `${code} · ${name}`, detail: description, open: FACTORY },
  ]);
  assert.deepEqual(rowsWith({ running: 2 })[0], { key: 'state', icon: 'play', tone: 'busy', text: 'Running 2 of 3', buttons: [pause] });
  assert.deepEqual(rowsWith({ paused: true, pausedWhy: 'Three stages failed in a row' })[0], {
    key: 'state',
    icon: 'pause',
    tone: 'warn',
    text: 'Paused',
    detail: 'Three stages failed in a row',
    buttons: [{ label: 'Resume', action: { op: 'factory', do: 'resume' } }],
  });
  const quota = { sessionPercent: 99, weekPercent: 10, resetsAt: null, pausedBy: 'quota' };
  assert.deepEqual([rowsWith({ quota })[0].text, rowsWith({ quota })[0].detail, rowsWith({ quota })[0].buttons], ['Paused: quota', undefined, [pause]]);
  assert.match(rowsWith({ waitingFor: 'resources', resources: { load: 9, cpus: 8, freeMb: 900 } })[0].detail, /^Load 9\.0 on 8 CPUs, 900 MB/);
});

test('the money of today is told against its cap, and none of it after midnight', () => {
  const todayWith = (spending, until = NOW + HOUR, rest = {}) => rowsOf(inFactory('fmode', [], { today: { started: 2, most: 1, spending, until, ...rest } }))[1];
  const row = { key: 'today', icon: 'money', open: FACTORY };
  assert.deepEqual(todayWith({ usd: 6.4, cap: 20, unmeasured: 0 }), { ...row, text: '$6.40 of $20.00 today', share: 0.32 });
  assert.deepEqual(todayWith({ usd: 5, cap: 20, unmeasured: 1 }), { ...row, text: '$5.00+ of $20.00 today', share: 0.25, detail: 'The cost of 1 run is not measured' });
  assert.deepEqual(todayWith({ usd: 0, cap: 20, unmeasured: 2 }), { ...row, text: '– of $20.00 today', share: 0, detail: 'The cost of 2 runs is not measured' });
  assert.deepEqual(todayWith({ usd: 5, cap: 20, unmeasured: 1 }, NOW), { ...row, text: '$0.00 of $20.00 today', share: 0 });
  assert.deepEqual([todayWith(null).text, todayWith(null, NOW).text], ['2 of 1 job today', '0 of 1 job today']);
});

test('what the factory did is told by what happened, one job alone opens, and nothing is marked as seen', () => {
  const entry = (jobId, rest = {}) => ({ jobId, title: `Job ${jobId}`, ...rest });
  const report = {
    since: ago(3 * HOUR),
    merged: [entry('a'), entry('b')],
    prReady: [entry('r')],
    needsYou: [entry('n'), entry('m')],
    stopped: [entry('s', { why: 'no quota' })],
    decided: [entry('d', { decision: 'kept the old name' })],
    recovered: [entry('e', { why: 'tried again' })],
    measures: { jobs: 9, rounds: 1, interventions: 0 },
  };
  const view = inFactory('freport', [ready('r', { prNumber: 40 }), asks('n'), asks('m')], { report });
  assert.deepEqual(
    rowsOf(view).map(({ icon, tone, text, meta, open }) => [icon, tone, text, meta, open]),
    [
      ['merge', 'good', '2 merged · Job a, Job b', undefined, FACTORY],
      ['pull', 'info', '1 pull request ready · Job r', '#40', openJob('r')],
      ['question', 'warn', '2 need you · Job n, Job m', undefined, FACTORY],
      ['cross', 'bad', '1 stopped · Job s: no quota', undefined, openJob('s')],
      ['check', 'neutral', '1 decided alone · Job d: kept the old name', undefined, openJob('d')],
      ['play', 'neutral', '1 went on alone · Job e: tried again', undefined, openJob('e')],
    ],
  );
  assert.equal(view.count, 'since 11:05');
  assert.doesNotMatch(JSON.stringify(view), /seen/);
  const only = (rest) => inFactory('freport', [asks('n'), branch('l'), ready('r')], { report: { ...report, merged: [], prReady: [], needsYou: [], stopped: [], decided: [], recovered: [], ...rest } });
  assert.deepEqual(only({}), { state: 'empty', text: 'Nothing new since your last look' }, 'the measures of the month are no news');
  assert.equal(rowsOf(only({ needsYou: [entry('n')] }))[0].text, '1 needs you · Job n');
  assert.deepEqual([rowsOf(only({ prReady: [entry('l'), entry('r')] }))[0].text, rowsOf(only({ prReady: [entry('l')] }))[0].meta], ['2 ready for you · Job l, Job r', undefined]);
});

test('a pull request is that of a job by its address, or by its number and its folder', () => {
  const part = { key: 'github.com/acme/shop', repoPath: SHOP };
  assert.equal(isPullOf(ready('a', { prUrl: 'https://GitHub.com/acme/shop/pull/12', folder: '/elsewhere' }), part, 12), true);
  assert.equal(isPullOf(ready('a', { prUrl: 'https://github.com/acme/shop-api/pull/12', folder: '/elsewhere' }), part, 12), false);
  assert.equal(isPullOf(ready('a'), part, 12), true);
  assert.equal(isPullOf(ready('a'), part, 13), false);
});
