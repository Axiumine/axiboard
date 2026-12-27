// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/prompt-improver.ts that test/prompt-improver.test.js leaves out: a shell that cannot be started, a run
// that is stopped (by the caller, on Windows or where the process group is gone), the entries of a transcript that are
// not turns, and a session that fails while it is improved.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const { createPromptImprover, turnOf, COMMAND_TEXT } = require(srcPaths.file('prompt-improver'));
const { runThroughShell } = require(srcPaths.file('shell-run'));

/** A child process as `spawn` gives it: the streams are event emitters, and a test says when it ends. */
function fakeChild({ kill = () => {} } = {}) {
  const child = new EventEmitter();
  Object.assign(child, {
    pid: 4242,
    stdout: new EventEmitter(),
    stderr: new EventEmitter(),
    stdin: Object.assign(new EventEmitter(), {
      end(text) {
        child.input = text;
      },
    }),
    kill,
  });
  return child;
}

const SPEC = { binary: 'claude', args: ['-p'], stdin: 'text', cwd: '/tmp', env: {}, timeoutMs: 0, launch: { shell: '/bin/zsh' } };

test('a shell that cannot be started gives code -1 with the reason', async () => {
  const result = await runThroughShell(SPEC, {
    spawn: () => {
      throw new Error('spawn EACCES');
    },
    platform: 'linux',
  });
  assert.deepEqual(result, { code: -1, stdout: '', stderr: 'spawn EACCES', timedOut: false, cancelled: false });
});

test('a run stopped by the caller on Windows ends the whole tree with taskkill, and a taskkill that cannot start falls back on the shell alone', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const signals = [];
  const child = fakeChild({
    kill: (signal) => {
      signals.push(signal);
      throw new Error('already gone');
    },
  });
  const started = [];
  const taskkills = [];
  const spawn = (command, args) => {
    started.push([command, args]);
    if (command !== 'taskkill') return child;
    taskkills.push(new EventEmitter());
    return taskkills.at(-1);
  };
  let stop;
  const running = runThroughShell(
    {
      ...SPEC,
      onKill: (kill) => {
        stop = kill;
      },
    },
    { spawn, platform: 'win32' },
  );
  child.stdout.emit('data', 'partial');
  stop();
  const taskkill = started.filter(([command]) => command === 'taskkill');
  assert.deepEqual(taskkill, [['taskkill', ['/pid', '4242', '/T']]], 'the polite end of the tree, not the shell alone');
  assert.deepEqual(signals, []);
  taskkills[0].emit('error', new Error('spawn taskkill ENOENT'));
  assert.deepEqual(signals, ['SIGTERM'], 'the shell alone, and a shell that is gone is not an error');
  t.mock.timers.tick(2000);
  assert.deepEqual(started.filter(([command]) => command === 'taskkill').at(-1), ['taskkill', ['/pid', '4242', '/T', '/F']], 'then the forced one');
  child.emit('close', null);
  assert.deepEqual(await running, { code: -1, stdout: 'partial', stderr: '', timedOut: false, cancelled: true });
});

test('a run that cannot signal the process group of its child signals the child alone; a run that fails to start ends with the message', async (t) => {
  const signals = [];
  const child = fakeChild({ kill: (signal) => signals.push(signal) });
  t.mock.method(process, 'kill', () => {
    throw Object.assign(new Error('ESRCH'), { code: 'ESRCH' });
  });
  let stop;
  const running = runThroughShell(
    {
      ...SPEC,
      timeoutMs: 5,
      onKill: (kill) => {
        stop = kill;
      },
    },
    { spawn: () => child, platform: 'linux' },
  );
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.deepEqual(signals, ['SIGTERM'], 'the timeout stopped it');
  child.emit('close', 143);
  const result = await running;
  assert.equal(result.timedOut, true);
  assert.equal(result.code, 143);
  stop();
  const broken = fakeChild();
  const failing = runThroughShell(SPEC, { spawn: () => broken, platform: 'linux' });
  broken.emit('error', new Error('spawn ENOENT'));
  assert.deepEqual(await failing, { code: -1, stdout: '', stderr: '\nspawn ENOENT', timedOut: false, cancelled: false });
});

test('what is no turn: no entry, a note of the CLI, a side chain, a piece of a request, a record without a role or with no text', () => {
  assert.equal(turnOf(null), null);
  assert.equal(turnOf(undefined), null);
  assert.equal(turnOf({ type: 'user', isMeta: true, message: { content: 'x' } }), null);
  assert.equal(turnOf({ type: 'user', isSidechain: true, message: { content: 'x' } }), null);
  assert.equal(turnOf({ type: 'api-request-blob', message: { role: 'user', content: 'x' } }), null);
  assert.equal(turnOf({ type: 'system', message: { content: 'x' } }), null);
  assert.equal(turnOf({ type: 'user', message: { content: '   ' } }), null);
  assert.equal(turnOf({ type: 'user', message: { content: 42 } }), null);
  assert.deepEqual(turnOf({ message: { role: 'assistant', content: [null, { type: 'text', text: ' a ' }, { type: 'text', text: 5 }, { type: 'image' }] } }), { role: 'assistant', text: 'a' });
  assert.equal(COMMAND_TEXT.test('<command-name>/clear</command-name>'), true);
});

test('a session that fails while its prompt is improved is an answer with the reason, and is said in the log', async () => {
  const errors = [];
  const improver = createPromptImprover({
    getSettings: () => ({ engine: 'session', context: 'none' }),
    getContext: async () => {
      throw new Error('the session went away');
    },
    newOpencodeId: () => 'ses_x',
    log: { error: (...args) => errors.push(args.map(String).join(' ')), warn() {} },
  });
  assert.deepEqual(await improver.improve('s1', 'make it better'), { ok: false, error: 'the session went away' });
  assert.match(errors[0], /\[prompt-improver]/);
  const withoutMessage = createPromptImprover({
    getSettings: () => ({ engine: 'session', context: 'none' }),
    getContext: async () => {
      throw Object.assign(Object.create(null), { toString: () => 'plain failure' });
    },
    newOpencodeId: () => 'ses_x',
    log: {},
  });
  assert.deepEqual(await withoutMessage.improve('s1', 'make it better'), { ok: false, error: 'plain failure' });
});

const runners = require(srcPaths.file('prompt-improver-runners'));

test('the text of a CLI that failed: colours taken off, the last line that says what went wrong, or the last line', () => {
  assert.equal(runners.stripAnsi('\u001b[31mred\u001b[0m and \u001b]0;title\u0007plain'), 'red and plain');
  assert.equal(runners.stripAnsi(null), '');
  assert.equal(runners.errorLine('starting\nERROR: provider denied the token\nbye'), 'provider denied the token');
  assert.equal(runners.errorLine('starting\nthe end'), 'the end');
  assert.equal(runners.errorLine(''), '');
  assert.equal(runners.LABELS.codex, 'Codex');
});
