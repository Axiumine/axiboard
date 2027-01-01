// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the widgets of the Overview ask for: each action opens its view or changes what it says.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Action } from '@axiboard/shared/overview/types';
import type { RemoteMethod } from '@axiboard/shared/remote/contract';
import { pressButtons, runAction, type ActionContext } from '../../../src/views/overview/actions';
import { restartSession } from '../../../src/views/overview/restart';
import { fakeShell, type FakeShell } from '../../support/shell-fake';

const PLAN = {
  trackerPath: '/p/plan-tracker.md',
  planPath: '/p/plan.md',
  todosPath: '/p/todos.md',
  hasPlan: true,
  todos: [{ id: 't1', text: 'A todo', done: false }],
  plan: { phases: [{ id: 'ph', title: 'Phase one', done: false, items: [{ id: 'it', text: 'An item', done: false }] }] },
};

const OK = { ok: true };
const ANSWERS = {
  'apply-plan-ops': OK,
  'get-project-plan': PLAN,
  'start-task': OK,
  'stop-task': OK,
  'restart-task': OK,
  'answer-confirmation': OK,
  'answer-permission': OK,
  'merge-queue-action': OK,
  'factory-action': OK,
  'stop-session': null,
  'launch-session': OK,
  'set-session-later': OK,
  'undo-session-change': OK,
  'review-activity': { sessionId: 'r1' },
  'knowledge-index': null,
  'get-project-tree': { projects: [{ id: 'p1', name: 'Demo', root: '/p', folders: [{ path: '/p/extra', mode: 'in-place' }] }] },
  'get-factory-state': { jobs: [{ id: 'j', stage: 'needs-info' }] },
  'knowledge-query': { name: 'f' },
};

function setup(replies: unknown[] = [], answers: Parameters<typeof fakeShell>[0] = ANSWERS): { shell: FakeShell; context: ActionContext; read: string[][] } {
  const shell = fakeShell(answers, replies);
  const read: string[][] = [];
  return {
    shell,
    read,
    context: {
      shell,
      projectId: 'p1',
      readAgain: async (sources) => {
        read.push([...sources]);
        await Promise.resolve();
      },
    },
  };
}

const run = async (action: Action, replies: unknown[] = []) => {
  const all = setup(replies);
  await runAction(all.context, action, { sources: ['plan'] });
  return all;
};

const OPENED: [Action, string, object][] = [
  [{ op: 'open-tab', tab: 'plan' }, 'plan.plan', { projectId: 'p1' }],
  [{ op: 'open-tab', tab: 'git', view: 'pulls', repoPath: '/r' }, 'github.pulls', { projectId: 'p1', folder: '/r' }],
  [{ op: 'open-commit', vcs: 'git', repoPath: '/r', hash: 'abc' }, 'git.graph', { projectId: 'p1', folder: '/r', focusOn: { commit: 'abc' } }],
  [{ op: 'open-changes', vcs: 'git' }, 'git.changes', { projectId: 'p1' }],
  [{ op: 'open-changes', vcs: 'git', repoPath: '/r', file: { path: 'a', oldPath: null, code: ' M', kind: 'modified', side: 'unstaged' } }, 'git.changes', { projectId: 'p1', folder: '/r', focusOn: { file: 'a' } }],
  [{ op: 'open-merged', repoPath: '/r', mainPath: '/m' }, 'worktrees.list', { projectId: 'p1', folder: '/m', focusOn: { merged: '1' } }],
  [{ op: 'open-session', id: 's1' }, 'sessions.chat', { projectId: 'p1', sessionId: 's1' }],
  [{ op: 'open-sessions' }, 'sessions.project', { projectId: 'p1', focusOn: {} }],
  [{ op: 'open-sessions', step: 'idle', withClosed: true }, 'sessions.project', { projectId: 'p1', focusOn: { next: 'idle', closed: '1' } }],
  [{ op: 'open-file', path: 'a.md' }, 'files.editor', { projectId: 'p1', folder: '/p', focusOn: { path: 'a.md' } }],
  [{ op: 'open-file', path: '/p/extra/b.md' }, 'files.editor', { projectId: 'p1', folder: '/p/extra', focusOn: { path: 'b.md' } }],
  [{ op: 'open-tab', tab: 'files', repoPath: '/r' }, 'files.tree', { projectId: 'p1', folder: '/r' }],
  [{ op: 'open-tab', tab: 'plan', view: 'ph' }, 'plan.plan', { projectId: 'p1', focusOn: { phase: 'ph' } }],
  [{ op: 'open-pull-request', repoPath: '/r', number: 3 }, 'github.pulls', { projectId: 'p1', folder: '/r', focusOn: { number: '3' } }],
  [{ op: 'open-merge-request', repoPath: '/r', iid: 4 }, 'gitlab.mrs', { projectId: 'p1', folder: '/r', focusOn: { iid: '4' } }],
  [{ op: 'open-issue', repoPath: '/r', number: 5 }, 'github.issues', { projectId: 'p1', folder: '/r', focusOn: { number: '5' } }],
  [{ op: 'open-issue', repoPath: '/r', number: 5, service: 'gitlab' }, 'gitlab.issues', { projectId: 'p1', folder: '/r', focusOn: { number: '5' } }],
  [{ op: 'open-run', repoPath: '/r', runId: 6 }, 'github.actions', { projectId: 'p1', folder: '/r', focusOn: { run: '6' } }],
  [{ op: 'open-run', repoPath: '/r', runId: 6, service: 'gitlab' }, 'gitlab.pipelines', { projectId: 'p1', folder: '/r', focusOn: { pipeline: '6' } }],
  [{ op: 'open-deployments', repoPath: '/r' }, 'github.actions', { projectId: 'p1', folder: '/r', focusOn: { page: 'deployments' } }],
  [{ op: 'open-job', jobId: 'j' }, 'factory.main', { projectId: 'p1', focusOn: { jobId: 'j' } }],
  [{ op: 'open-job', jobId: 'j', at: 'answer' }, 'factory.main', { projectId: 'p1', focusOn: { jobId: 'j', at: 'answer' } }],
  [{ op: 'open-signal', kind: 'retried', subject: 'Bash' }, 'activity.main', { projectId: 'p1', focusOn: { kind: 'retried', subject: 'Bash' } }],
  [{ op: 'open-symbol', folder: '/r', name: 'f' }, 'knowledge.symbol', { projectId: 'p1', folder: '/r', focusOn: { name: 'f' } }],
  [{ op: 'open-schedule', id: 'sc' }, 'schedules.edit-project', { projectId: 'p1', focusOn: { id: 'sc' } }],
  [{ op: 'open-agent-setup' }, 'agent-setup.review', { projectId: 'p1' }],
  [{ op: 'open-page', page: 'stats' }, 'usage.main', {}],
  [{ op: 'open-page', page: 'task-manager' }, 'processes.processes', {}],
  [{ op: 'open-page', page: 'schedules' }, 'schedules.project', { projectId: 'p1' }],
  [{ op: 'commit' }, 'git.changes', { projectId: 'p1', focusOn: { commit: '1' } }],
  [{ op: 'new-pull-request' }, 'github.pulls', { projectId: 'p1', focusOn: { new: '1' } }],
  [{ op: 'new-pull-request', service: 'gitlab', repoPath: '/r' }, 'gitlab.mrs', { projectId: 'p1', folder: '/r', focusOn: { new: '1' } }],
  [{ op: 'new-session' }, 'sessions.new', { projectId: 'p1' }],
  [{ op: 'pick-task' }, 'tasks.list', { projectId: 'p1' }],
  [{ op: 'write-file', name: 'note.md' }, 'sessions.note', { projectId: 'p1' }],
  [{ op: 'write-file', name: 'memory.md' }, 'files.editor', { projectId: 'p1', folder: '/p', focusOn: { path: 'memory.md', create: '1' } }],
  [{ op: 'turn-on', what: 'queue' }, 'merge-queue.queue', { projectId: 'p1' }],
  [{ op: 'turn-on', what: 'factory' }, 'factory.main', { projectId: 'p1' }],
  [{ op: 'turn-on', what: 'activity' }, 'projects.settings', { projectId: 'p1', focusOn: { row: 'activity' } }],
  [{ op: 'open-tab', tab: 'settings' }, 'projects.settings', { projectId: 'p1' }],
  [{ op: 'open-tab', tab: 'settings', repoPath: '/r' }, 'settings.folder', { projectId: 'p1', folder: '/r' }],
  [{ op: 'open-tab', tab: 'knowledge' }, 'knowledge.graph', { projectId: 'p1' }],
  [{ op: 'sign-in', service: 'github' }, 'github.pulls', { projectId: 'p1' }],
  [{ op: 'sign-in', service: 'gitlab' }, 'gitlab.mrs', { projectId: 'p1' }],
  [{ op: 'task', do: 'log', folder: '/r', name: 'build' }, 'tasks.log', { projectId: 'p1', folder: '/r', focusOn: { label: 'build' } }],
];

test('every action that opens something goes to its view, and reads nothing again', async () => {
  for (const [action, viewId, target] of OPENED) {
    const { shell, read } = await run(action);
    assert.deepEqual(shell.opened, [{ viewId, target }], JSON.stringify(action));
    assert.deepEqual(read, []);
  }
});

test('a tab the terminal has not, and an address, are told', async () => {
  assert.match((await run({ op: 'open-tab', tab: 'overview' })).shell.noticed[0] ?? '', /not a view/);
  assert.deepEqual((await run({ op: 'open-url', url: 'https://example.invalid' })).shell.noticed, ['https://example.invalid']);
  assert.deepEqual((await run({ op: 'open-pull-request', repoPath: '/r', number: 3, url: 'https://example.invalid/3' })).shell.noticed, ['https://example.invalid/3']);
});

test('where an address can be shown it is, to open or to copy', async () => {
  const shown: string[] = [];
  const { context, shell } = setup();
  await runAction({ ...context, showLink: (url) => shown.push(url) }, { op: 'open-url', url: 'https://example.invalid' }, { sources: [] });
  assert.deepEqual(shown, ['https://example.invalid']);
  assert.deepEqual(shell.noticed, []);
});

test('what is gone is said: a file of no folder, a project, a job and its question', async () => {
  const outside = await run({ op: 'open-file', path: '/elsewhere/a.md' });
  assert.match(outside.shell.noticed[0] ?? '', /not in a folder of the project/);
  const lost = setup([], { ...ANSWERS, 'get-project-tree': { projects: [] } });
  await runAction(lost.context, { op: 'write-file', name: 'CLAUDE.md' }, { sources: [] });
  assert.match(lost.shell.noticed[0] ?? '', /project is no longer there/);
  assert.match((await run({ op: 'open-job', jobId: 'other' })).shell.noticed[0] ?? '', /job is no longer there/);
  assert.match((await run({ op: 'open-job', jobId: 'j', at: 'spec' })).shell.noticed[0] ?? '', /no longer waits/);
  assert.deepEqual((await run({ op: 'open-job', jobId: 'j', at: 'answer' })).shell.opened, [{ viewId: 'factory.main', target: { projectId: 'p1', focusOn: { jobId: 'j', at: 'answer' } } }]);
});

test('a function the graph has no more is said, and nothing opens', async () => {
  const symbol: Action = { op: 'open-symbol', folder: '/r', name: 'f' };
  const found = await run(symbol);
  assert.deepEqual(found.shell.link.callsOf('knowledge-query'), [['p1', '/r', 'get_code_snippet', { qualified_name: 'f', source_mode: 'outline', max_lines: 1 }]]);
  for (const [answer, said] of [
    [{ code: 'not-indexed', error: 'x' }, /no longer in the code graph/],
    [{ error: 'codebase-memory-mcp is not installed' }, /not installed/],
  ] as const) {
    const all = setup([], { ...ANSWERS, 'knowledge-query': answer });
    await runAction(all.context, symbol, { sources: [] });
    assert.match(all.shell.noticed[0] ?? '', said);
    assert.deepEqual(all.shell.opened, []);
  }
});

test('an address is told and shown without what would change the screen', async () => {
  const url = 'https://example.invalid/\u001b[31ma\n\u0007b';
  assert.deepEqual((await run({ op: 'open-url', url })).shell.noticed, ['https://example.invalid/ab']);
});

const CHANGED: [Action, RemoteMethod, unknown[]][] = [
  [{ op: 'set-plan-item', id: 'it', done: true }, 'apply-plan-ops', ['p1', [{ op: 'set_done', id: 'it', done: true }]]],
  [{ op: 'add-todo', text: 'Written' }, 'apply-plan-ops', ['p1', [{ op: 'add_todo', text: 'Written' }]]],
  [{ op: 'task', do: 'start', folder: '/r', name: 'build' }, 'start-task', ['/r', 'build']],
  [{ op: 'task', do: 'stop', folder: '/r', name: 'build', startedAt: 7 }, 'stop-task', ['/r', 'build', 7]],
  [{ op: 'task', do: 'restart', folder: '/r', name: 'build', startedAt: 7 }, 'restart-task', ['/r', 'build', 7]],
  [{ op: 'answer-confirmation', id: 'c', yes: true }, 'answer-confirmation', ['c', true]],
  [{ op: 'answer-permission', sessionId: 's1', callId: 'c1', yes: true }, 'answer-permission', ['s1', 'c1', true]],
  [{ op: 'queue', do: 'retry', entryId: 'e' }, 'merge-queue-action', ['p1', { op: 'retry', entryId: 'e' }]],
  [{ op: 'factory', do: 'pause' }, 'factory-action', ['p1', { op: 'pause', on: true }]],
  [{ op: 'factory', do: 'resume' }, 'factory-action', ['p1', { op: 'pause', on: false }]],
  [{ op: 'factory', do: 'approve-spec', jobId: 'j' }, 'factory-action', ['p1', { op: 'job', jobId: 'j', action: { op: 'approve-spec' } }]],
  [{ op: 'bring-back', id: 's1' }, 'set-session-later', ['s1', null]],
  [{ op: 'undo-change', sessionId: 's1', changeId: 2 }, 'undo-session-change', ['s1', 2]],
  [{ op: 'index-folder', folder: '/r' }, 'knowledge-index', ['p1', '/r', {}]],
];

test('every action that changes something asks the engine and reads its sources again', async () => {
  for (const [action, method, params] of CHANGED) {
    const { shell, read } = await run(action);
    assert.deepEqual(shell.link.callsOf(method), [params], JSON.stringify(action));
    assert.deepEqual(read, [['plan']], JSON.stringify(action));
  }
});

test('reading again reads the sources it names', async () => {
  const { read } = await run({ op: 'read-again', sources: ['git'] });
  assert.deepEqual(read, [['git']]);
});

test('a todo with no words is asked for, and nothing is added without them', async () => {
  const written = await run({ op: 'add-todo', text: '' }, ['  New one  ']);
  assert.deepEqual(written.shell.link.callsOf('apply-plan-ops'), [['p1', [{ op: 'add_todo', text: 'New one' }]]]);
  const left = await run({ op: 'add-todo', text: '' });
  assert.equal(left.shell.link.calls.length, 0);
  assert.deepEqual(left.read, []);
});

test('a session starts on a phase, an item or a todo, with its words', async () => {
  for (const [file, id, text] of [
    ['plan', 'ph', 'Phase one'],
    ['plan', 'it', 'An item'],
    ['todos', 't1', 'A todo'],
  ] as const) {
    const { shell } = await run({ op: 'start-plan-item', file, id });
    const [first] = shell.opened;
    assert.ok(first);
    assert.equal(first.target.focusOn?.['planText'], text);
    assert.notEqual(first.target.focusOn['prompt'], '');
  }
  const gone = await run({ op: 'start-plan-item', file: 'plan', id: 'nope' });
  assert.match(gone.shell.noticed[0] ?? '', /no longer in the plan/);
  const todo = await run({ op: 'start-plan-item', file: 'todos', id: 'nope' });
  assert.match(todo.shell.noticed[0] ?? '', /no longer in the plan/);
});

test('the review is asked first', async () => {
  const no = await run({ op: 'review-activity' }, [false]);
  assert.equal(no.shell.link.calls.length, 0);
  const yes = await run({ op: 'review-activity' }, [true]);
  assert.deepEqual(yes.shell.opened, [{ viewId: 'sessions.chat', target: { projectId: 'p1', sessionId: 'r1' } }]);
});

test('a button with a question runs only after a yes', async () => {
  const button = { label: 'Stop', action: { op: 'bring-back' as const, id: 's1' }, confirm: 'Stop it?\nIt is working.' };
  const no = setup([false]);
  await runAction(no.context, button.action, { button, sources: [] });
  assert.equal(no.shell.link.calls.length, 0);
  assert.deepEqual(
    no.shell.asked.map((one) => one.title),
    ['Stop it?'],
  );
  const yes = setup([true]);
  await runAction(yes.context, button.action, { button: { ...button, confirm: 'Sure?' }, sources: [] });
  assert.equal(yes.shell.link.calls.length, 1);
});

test('what cannot be done is told, not thrown', async () => {
  const closed = setup([], { ...ANSWERS, 'answer-confirmation': { ok: false } });
  await runAction(closed.context, { op: 'answer-confirmation', id: 'c', yes: true }, { sources: [] });
  assert.match(closed.shell.noticed[0] ?? '', /no longer open/);
  const answered = setup([], { ...ANSWERS, 'answer-permission': { error: 'It does not ask this any more.' } });
  await runAction(answered.context, { op: 'answer-permission', sessionId: 's1', callId: 'c1', yes: true }, { sources: [] });
  assert.match(answered.shell.noticed[0] ?? '', /does not ask this/);
  const gone = await run({ op: 'factory', do: 'approve-spec' });
  assert.match(gone.shell.noticed[0] ?? '', /job is no longer there/);
});

test('a permission allowed from the list of buttons says what it allows first; a no does not ask', async () => {
  const answer = (yes: boolean) => ({ label: yes ? 'Allow' : 'Deny', action: { op: 'answer-permission' as const, sessionId: 's1', callId: 'c1', yes } });
  const buttons = [answer(false), answer(true)];
  const origin = { asks: 'Bash: make clean', sources: [] };
  const left = setup(['Allow', false]);
  await pressButtons(left.context, buttons, origin);
  assert.match(JSON.stringify(left.shell.asked), /Allow this\?.*make clean/);
  assert.equal(left.shell.link.calls.length, 0);
  const given = setup(['Allow', true]);
  await pressButtons(given.context, buttons, origin);
  assert.deepEqual(given.shell.link.callsOf('answer-permission'), [['s1', 'c1', true]]);
  const denied = setup(['Deny']);
  await pressButtons(denied.context, buttons, origin);
  assert.deepEqual(denied.shell.link.callsOf('answer-permission'), [['s1', 'c1', false]]);
});

test('the only button of a line is pressed, more are picked from', async () => {
  const buttons = [
    { label: 'Yes', action: { op: 'answer-confirmation' as const, id: 'c', yes: true } },
    { label: 'No', action: { op: 'answer-confirmation' as const, id: 'c', yes: false } },
  ];
  const picked = setup(['No']);
  await pressButtons(picked.context, buttons, { sources: [] });
  assert.deepEqual(picked.shell.link.callsOf('answer-confirmation'), [['c', false]]);
  const left = setup();
  await pressButtons(left.context, buttons, { sources: [] });
  assert.equal(left.shell.link.calls.length, 0);
  const only = setup();
  await pressButtons(only.context, buttons.slice(0, 1), { sources: [] });
  assert.deepEqual(only.shell.link.callsOf('answer-confirmation'), [['c', true]]);
});

const SESSION = { sessionId: 's1', projectId: 'p1', projectPath: '/p', runtime: 'claude', type: 'claude', name: 'One', summary: '', firstPrompt: '', modified: '2026-12-01T00:00:00Z' };

function restartAnswers(state: object | null, active: unknown[] = []) {
  return {
    ...ANSWERS,
    'get-projects': [{ folder: '-p', projectPath: '/p', sessions: [SESSION] }],
    'get-session-states': state ? [{ sessionId: 's1', ...state }] : [],
    'get-active-sessions': active,
  };
}

const restart = async (answers: Parameters<typeof fakeShell>[0], replies: unknown[] = [], busy = false) => {
  const all = setup(replies, answers);
  await runAction(all.context, { op: 'restart-session', id: 's1', busy }, { sources: ['restart'] });
  return all;
};

test('a session that runs is stopped, seen to end and resumed', async () => {
  const { shell, read } = await restart(restartAnswers({ exited: false }));
  assert.deepEqual(shell.link.callsOf('stop-session'), [['s1']]);
  assert.deepEqual(shell.link.callsOf('launch-session'), [[{ mode: 'resume', sessionId: 's1' }]]);
  assert.deepEqual(read, [['restart']]);
});

test('one that began to work since its row was drawn is asked about first', async () => {
  const no = await restart(restartAnswers({ busy: true }), [false]);
  assert.equal(no.shell.link.callsOf('stop-session').length, 0);
  assert.deepEqual(no.read, []);
  const yes = await restart(restartAnswers({ busy: true }), [true]);
  assert.equal(yes.shell.link.callsOf('launch-session').length, 1);
  const asked = await restart(restartAnswers({ busy: true }), [], true);
  assert.equal(asked.shell.link.callsOf('launch-session').length, 1);
});

test('what cannot be restarted is left alone, and a failure is told', async () => {
  const unknown = await restart({ ...restartAnswers({ exited: false }), 'get-projects': [] });
  assert.match(unknown.shell.noticed[0] ?? '', /no conversation/);
  const over = await restart(restartAnswers(null));
  assert.match(over.shell.noticed[0] ?? '', /not running/);
  assert.equal(over.shell.link.callsOf('stop-session').length, 0);
  const failed = await restart({ ...restartAnswers({ exited: false }), 'launch-session': { error: 'No CLI' } });
  assert.match(failed.shell.noticed[0] ?? '', /did not start again: No CLI\. Open it to try again\./);
});

test('a session that left the lists is not one to open again, and the reason ends once', async () => {
  const saved = 'This session has no saved conversation to go on from. Start a new session.';
  const answers = restartAnswers({ exited: false });
  // Read again after the failure, the lists no longer have it, or cannot be read.
  for (const after of [() => [], () => Promise.reject(new Error('gone'))]) {
    let reads = 0;
    const listed = answers['get-projects'];
    const { shell } = await restart({ ...answers, 'get-projects': () => (reads++ ? after() : listed), 'launch-session': { error: saved } });
    assert.equal(shell.noticed[0], `The session stopped, and did not start again: ${saved}`);
  }
});

test('one that does not stop is not resumed', async () => {
  const shell = fakeShell(restartAnswers({ exited: false }, ['s1']));
  await assert.rejects(restartSession(shell, { id: 's1', busy: false }, 0), /did not stop/);
  assert.equal(shell.link.callsOf('launch-session').length, 0);
  assert.equal(shell.link.callsOf('get-active-sessions').length, 20);
});
