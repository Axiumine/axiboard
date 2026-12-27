// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The widgets of the project (shared/src/overview/widgets/project.ts): its actions, its note, its tasks and schedules,
// what is left of the plan, and what its sessions take of the computer.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { ago, DAY, HOUR, MINUTE, NOW, rowsOf, viewIn, wrongStates } = require('../testing/overview-rig');

const SHOP = '/work/shop';
const API = '/work/shop-api';
const task = (name, rest = {}) => ({ folder: SHOP, name, state: 'idle', startedAt: null, endedAt: null, exitCode: null, isStopping: false, ...rest });
const schedule = (id, rest = {}) => ({ id, name: `Task ${id}`, nextAt: NOW + 2 * HOUR, paused: null, lastRunAt: null, lastSessionId: null, skipped: null, ...rest });
const process = (sessionId, bytes, cpu, session = `Session ${sessionId}`) => ({ sessionId, session, bytes, cpu });
const limit = (used, rest = {}) => ({ key: '5h', label: '5h', used, resetsAt: null, ...rest });
const tasksIn = (tasks, unread = []) => viewIn('tasks', { tasks: { tasks, unread } });
const quotaIn = (parts, account = null) => viewIn('quota', { quota: { account, parts } });
const MB = 1024 * 1024;

test('all of them say when they are being read, off or failed', () => {
  assert.deepEqual(wrongStates('note', { note: { text: 'Buy milk' } }), []);
  assert.deepEqual(wrongStates('tasks', { tasks: { tasks: [task('dev')], unread: [] } }), []);
  assert.deepEqual(wrongStates('schedules', { schedules: { schedules: [schedule('a')] } }), []);
  assert.deepEqual(wrongStates('quota', { quota: { account: null, parts: [{ cli: 'claude', windows: [limit(10)] }] } }), []);
  assert.deepEqual(wrongStates('memory', { processes: { sessions: [process('a', MB, null)] } }), []);
});

test('with nothing to show each says so, and what can be done', () => {
  const none = [
    ['note', { note: { text: '' } }, 'No note yet'],
    ['tasks', { tasks: { tasks: [], unread: [] } }, 'No tasks in this project'],
    ['schedules', { schedules: { schedules: [] } }, 'Nothing scheduled'],
    ['quota', { quota: { account: null, parts: [{ cli: 'codex', windows: [] }] } }, 'No plan to read'],
    ['memory', { processes: { sessions: [] } }, 'No session is running'],
  ];
  for (const [id, values, text] of none) {
    const { act, ...view } = viewIn(id, values);
    assert.deepEqual(view, { state: 'empty', text });
    assert.deepEqual(act, id === 'note' ? { label: 'Write one', action: { op: 'write-file', name: 'note.md' } } : undefined);
  }
});

test('the quick actions read nothing, and are always there', () => {
  assert.deepEqual(viewIn('actions', {}), { state: 'ready', body: { kind: 'own' } });
});

test('a note is told line by line, with its headings strong', () => {
  assert.deepEqual(viewIn('note', { note: { text: '# This week\nAsk about the invoice\n#not a heading' } }), {
    state: 'ready',
    body: { kind: 'text', lines: [{ text: '# This week', strong: true }, { text: 'Ask about the invoice' }, { text: '#not a heading' }] },
  });
});

test('a task says how it is and has the buttons for that', () => {
  const what = { op: 'task', folder: SHOP, name: 'dev' };
  const run = [{ label: 'Run', action: { ...what, do: 'start' } }];
  const startedAt = NOW - 3 * MINUTE;
  const stopIt = [
    { label: 'Restart', action: { ...what, do: 'restart', startedAt } },
    { label: 'Stop', action: { ...what, do: 'stop', startedAt } },
  ];
  const open = { ...what, do: 'log' };
  const ended = { startedAt: NOW - HOUR, endedAt: NOW - 5 * MINUTE };
  for (const [rest, says] of [
    [{}, { icon: 'play', tone: 'neutral', buttons: run }],
    [
      { state: 'running', startedAt },
      { icon: 'play', tone: 'good', state: 'running', meta: 'for 3m', buttons: stopIt, open },
    ],
    [
      { state: 'running', startedAt: NOW - 1000 },
      {
        icon: 'play',
        tone: 'good',
        state: 'running',
        meta: 'just now',
        open,
        buttons: stopIt.map(({ label, action }) => ({ label, action: { ...action, startedAt: NOW - 1000 } })),
      },
    ],
    // A run nobody knows the start of cannot be named, and so not stopped from here.
    [{ state: 'running' }, { icon: 'play', tone: 'good', state: 'running', open }],
    [
      { state: 'running', startedAt, isStopping: true },
      { icon: 'play', tone: 'neutral', state: 'stopping', meta: 'for 3m', open },
    ],
    [
      { state: 'exited', exitCode: 0, ...ended },
      { icon: 'check', tone: 'neutral', state: 'finished', meta: '5m ago', buttons: run, open },
    ],
    [
      { state: 'exited', exitCode: 2, ...ended },
      { icon: 'cross', tone: 'bad', state: 'exited 2', meta: '5m ago', buttons: run, open },
    ],
    [
      { state: 'failed', ...ended },
      { icon: 'cross', tone: 'bad', state: 'failed', meta: '5m ago', buttons: run, open },
    ],
    [
      { state: 'stopped', ...ended },
      { icon: 'play', tone: 'neutral', state: 'stopped', meta: '5m ago', buttons: run, open },
    ],
    [{ cannotRun: 'It needs an input' }, { icon: 'cross', tone: 'neutral', state: 'cannot run', detail: 'It needs an input' }],
  ]) {
    assert.deepEqual(rowsOf(tasksIn([task('dev', rest)])), [{ key: `${SHOP}\0dev`, text: 'dev', ...says }]);
  }
});

test('the tasks that run come first, then the last to end, then those never run', () => {
  const view = tasksIn([
    task('build'),
    task('old', { state: 'exited', exitCode: 0, endedAt: NOW - DAY }),
    task('dev', { state: 'running', startedAt: NOW - HOUR }),
    task('new', { state: 'failed', endedAt: NOW - HOUR }),
    task('api', { folder: API, state: 'running', startedAt: NOW - MINUTE }),
    task('lint', { folder: API }),
  ]);
  assert.deepEqual(
    rowsOf(view).map(({ text }) => text),
    ['api · shop-api', 'dev · shop', 'new · shop', 'old · shop', 'build · shop', 'lint · shop-api'],
  );
  assert.deepEqual([view.count, view.total, view.trouble], ['2 running', 6, undefined]);
  assert.equal(tasksIn([task('build')]).count, undefined);
});

test('a folder whose tasks cannot be read is told, and never as one without tasks', () => {
  const act = { label: 'Retry', action: { op: 'read-again', sources: ['tasks'] } };
  const one = { text: 'Could not read the tasks of shop-api', why: 'It is not JSON.', act };
  const unread = [{ folder: API, message: 'It is not JSON.' }];
  assert.deepEqual(tasksIn([task('dev')], unread).trouble, one);
  assert.deepEqual(tasksIn([], unread), { state: 'error', ...one });
  assert.deepEqual(tasksIn([], [...unread, { folder: SHOP, message: 'No access.' }]), {
    state: 'error',
    text: 'Could not read the tasks of 2 folders',
    why: 'shop-api: It is not JSON.\nshop: No access.',
    act,
  });
});

test('a schedule says when it runs next or why it does not, and what became of the last time', () => {
  for (const [rest, says] of [
    [{}, { icon: 'clock', tone: 'info', state: '16:05', detail: 'never ran' }],
    [
      { nextAt: NOW + DAY, lastRunAt: ago(DAY) },
      { icon: 'clock', tone: 'info', state: 'tomorrow 14:05', detail: 'ran yesterday' },
    ],
    [{ nextAt: null }, { icon: 'clock', tone: 'info', state: 'no next run', detail: 'never ran' }],
    [
      { skipped: 'no new commits', lastRunAt: ago(DAY) },
      { icon: 'clock', tone: 'warn', state: 'skipped · 16:05', detail: 'skipped: no new commits' },
    ],
    [{ paused: 'project done' }, { icon: 'pause', state: 'project done', detail: 'never ran' }],
    [
      { paused: 'over', nextAt: null, lastRunAt: ago(5 * MINUTE) },
      { icon: 'pause', state: 'done', detail: 'ran 5m ago' },
    ],
    [
      { paused: 'missed', nextAt: null, skipped: 'the computer was off' },
      { icon: 'pause', tone: 'warn', state: 'skipped', detail: 'skipped: the computer was off' },
    ],
    [
      { paused: 'missed', nextAt: null },
      { icon: 'pause', state: 'missed', detail: 'never ran' },
    ],
  ]) {
    assert.deepEqual(rowsOf(viewIn('schedules', { schedules: { schedules: [schedule('a', rest)] } })), [{ key: 'a', text: 'Task a', lines: 1, open: { op: 'open-schedule', id: 'a' }, ...says }]);
  }
});

test('the next schedule to run comes first and those that are off last; one that ran opens its session', () => {
  const view = viewIn('schedules', { schedules: { schedules: [schedule('off', { paused: 'off', nextAt: NOW }), schedule('never', { nextAt: null }), schedule('late', { nextAt: NOW + DAY }), schedule('soon', { lastSessionId: 's1' })] } });
  assert.deepEqual(
    rowsOf(view).map(({ key }) => key),
    ['soon', 'late', 'never', 'off'],
  );
  assert.deepEqual(rowsOf(view)[0].open, { op: 'open-session', id: 's1' });
  assert.deepEqual([view.count, view.total], ['3 on', 4]);
});

test('a limit of a plan says how much of it is used and when it starts again, in a colour near its end', () => {
  const barOf = (window) => quotaIn([{ cli: 'claude', windows: [window] }]).body.bars[0];
  const bar = { key: 'claude:5h', label: 'Claude 5h', open: { op: 'open-page', page: 'stats' } };
  assert.deepEqual(barOf(limit(62.9, { resetsAt: NOW + 5 * HOUR })), { ...bar, share: 0.62, text: '62% · resets 19:05' });
  assert.deepEqual(barOf(limit(62, { resetsAt: NOW - 1 })), { ...bar, share: 0, text: 'has reset' });
  assert.deepEqual(
    [80, 81, 95, 96, 130, -4].map((used) => barOf(limit(used))),
    [
      { ...bar, share: 0.8, text: '80%' },
      { ...bar, share: 0.81, text: '81%', tone: 'warn' },
      { ...bar, share: 0.95, text: '95%', tone: 'warn' },
      { ...bar, share: 0.96, text: '96%', tone: 'bad' },
      { ...bar, share: 1, text: '100%', tone: 'bad' },
      { ...bar, share: 0, text: '0%' },
    ],
  );
});

test('the plans of the two CLIs stand together, and one that cannot be read is told', () => {
  const act = { label: 'Retry', action: { op: 'read-again', sources: ['quota'] } };
  const codex = { cli: 'codex', windows: [], failed: 'Not signed in.' };
  const view = quotaIn([{ cli: 'claude', windows: [limit(10), limit(20, { key: 'week', label: 'week' })] }, codex], 'Work');
  assert.deepEqual(
    view.body.bars.map(({ label }) => label),
    ['Claude 5h', 'Claude week'],
  );
  assert.deepEqual([view.count, view.trouble], ['Work', { text: 'Could not read the plan of Codex', why: 'Not signed in.', act }]);
  assert.deepEqual(quotaIn([{ cli: 'claude', windows: [], failed: 'No answer.' }, codex]), {
    state: 'error',
    text: 'Could not read the plan of Claude Code and Codex',
    why: 'No answer.\nNot signed in.',
    act,
  });
  assert.deepEqual(quotaIn([{ cli: 'codex', windows: [limit(1)] }]).body.bars[0].label, 'Codex 5h');
});

test('the sessions that take the most memory come first, with their part of the processor once it was measured', () => {
  const view = viewIn('memory', { processes: { sessions: [process('a', 100 * MB, null), process('b', 400 * MB, 12.4, '')] } });
  assert.deepEqual(view, {
    state: 'ready',
    count: '500 MB in all',
    body: {
      kind: 'bars',
      as: 'list',
      bars: [
        { key: 'b', label: 'New session', share: 1, text: '400 MB · 12%', open: { op: 'open-session', id: 'b' } },
        { key: 'a', label: 'Session a', share: 0.25, text: '100 MB', open: { op: 'open-session', id: 'a' } },
      ],
    },
  });
  assert.deepEqual(viewIn('memory', { processes: { sessions: [process('a', 0, 0)] } }).body.bars[0], { key: 'a', label: 'Session a', share: 0, text: '0 MB · 0%', open: { op: 'open-session', id: 'a' } });
});
