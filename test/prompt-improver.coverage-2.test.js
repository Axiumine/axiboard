// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/prompt-improver.ts where its other tests do not go: a session that is no session, a transcript that cannot
// be read, a run that fails in the way a CLI does, a stop that comes at each moment of a run, a Codex answer that
// cannot be read or removed, and what is said of an OpenCode helper session that cannot be hidden or deleted.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const { EventEmitter } = require('node:events');

const { createPromptImprover, turnsFromEntries } = require(srcPaths.file('prompt-improver'));
const { runThroughShell } = require(srcPaths.file('shell-run'));

const ANSWER = { code: 0, stdout: JSON.stringify({ type: 'result', subtype: 'success', result: '<improved_prompt>Better prompt</improved_prompt>' }), stderr: '' };
const OPENCODE_ANSWER = { code: 0, stdout: JSON.stringify({ type: 'text', part: { text: '<improved_prompt>From OpenCode</improved_prompt>' } }), stderr: '' };

/** Deps for an improver; `context` is what getContext gives (a bare one by default), `run` answers every run. */
function setup({ settings = {}, context = {}, run = () => ANSWER, extra = {} } = {}) {
  const calls = [];
  const warned = [];
  const deps = {
    getSettings: () => ({ engine: 'session', context: 'recent', recentTurns: 4, ...settings }),
    getContext: async () => ({ runtime: 'claude', isPlainTerminal: false, project: 'demo', version: '2.1.332', entries: [], ...context }),
    run: async (spec) => {
      calls.push(spec);
      return run(spec);
    },
    newOpencodeId: () => 'ses_helper',
    log: { warn: (...args) => warned.push(args.map(String).join(' ')), error() {} },
    ...extra,
  };
  return { deps, calls, warned };
}

class FakeChild extends EventEmitter {
  constructor() {
    super();
    this.pid = 4242;
    this.stdout = new EventEmitter();
    this.stderr = new EventEmitter();
    this.stdin = Object.assign(new EventEmitter(), { end() {} });
    this.kill = () => {};
  }
}

test('a run with no launch to go through is refused, and a child that errors and then closes ends once', async () => {
  const spec = { binary: 'claude', args: ['-p'], stdin: 'x', cwd: '/tmp', env: {}, timeoutMs: 0 };
  await assert.rejects(runThroughShell(spec, { spawn: () => new FakeChild(), platform: 'linux' }), TypeError);
  const child = new FakeChild();
  const running = runThroughShell({ ...spec, launch: { shell: '/bin/zsh' } }, { spawn: () => child, platform: 'linux' });
  child.emit('error', new Error('spawn broke'));
  child.emit('close', 2);
  assert.deepEqual(await running, { code: -1, stdout: '', stderr: '\nspawn broke', timedOut: false, cancelled: false });
});

test('no entries of a transcript are no turns', () => {
  assert.deepEqual(turnsFromEntries(null, 3), []);
  assert.deepEqual(turnsFromEntries(undefined, 3), []);
  assert.deepEqual(turnsFromEntries([{ type: 'user', message: { content: 'x' } }], 0), []);
});

test('a session that is not named is no session, and a transcript that cannot be read does not stop the run', async () => {
  const { deps, calls } = setup({
    context: {
      readEntries: async () => {
        throw new Error('transcript gone');
      },
    },
  });
  const improver = createPromptImprover(deps);
  for (const nobody of [undefined, null, '', 7]) assert.deepEqual(await improver.improve(nobody, 'x'), { ok: false, error: 'No session.' });
  const answered = await improver.improve('s1', 'fix login');
  assert.equal(answered.ok, true);
  assert.equal(calls[0].stdin.includes('[user]'), false, 'no conversation went with it');
  const none = setup({ context: { readEntries: async () => null } });
  assert.equal((await createPromptImprover(none.deps).improve('s1', 'fix login')).ok, true);
});

test('a run with no folder, no environment and no launch is run in the home folder with the colours off', async () => {
  const { deps, calls } = setup();
  assert.equal((await createPromptImprover(deps).improve('s1', 'fix login')).ok, true);
  assert.equal(calls[0].cwd, os.homedir());
  assert.equal(calls[0].env.NO_COLOR, '1');
  assert.equal(calls[0].launch, undefined);
});

test('a CLI that is not found, or that takes too long, is said in the words of the settings', async () => {
  const notFound = setup({ run: () => ({ code: 127, stdout: '', stderr: '' }) });
  assert.match((await createPromptImprover(notFound.deps).improve('s1', 'x')).error, /was not found in your login shell/);
  const slow = setup({ run: () => ({ code: -1, stdout: '', stderr: '', timedOut: true }) });
  assert.match((await createPromptImprover(slow.deps).improve('s1', 'x')).error, /took longer than \d+ s/);
});

test('a stop that comes while the transcript is read ends the improving before anything runs', async () => {
  let release;
  const { deps, calls } = setup({
    context: {
      readEntries: () =>
        new Promise((resolve) => {
          release = () => resolve([]);
        }),
    },
  });
  const improver = createPromptImprover(deps);
  const improving = improver.improve('s1', 'fix login');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(improver.cancel('s1'), true);
  release();
  assert.deepEqual(await improving, { ok: false, cancelled: true, error: 'Cancelled.' });
  assert.deepEqual(calls, []);
});

test('a stop that comes before the run says how to stop it is carried out as soon as it does', async () => {
  let improver;
  let stopped = 0;
  const { deps } = setup({
    run: (spec) => {
      assert.equal(improver.cancel('s1'), true);
      spec.onKill(() => {
        stopped += 1;
      });
      return { code: 0, stdout: '', stderr: '' };
    },
  });
  improver = createPromptImprover(deps);
  assert.deepEqual(await improver.improve('s1', 'x'), { ok: false, cancelled: true, error: 'Cancelled.' });
  assert.equal(stopped, 1);
});

test('Codex: an answer file that cannot be read is no answer, and one that cannot be removed does not change the outcome', async () => {
  const removed = [];
  const fsImpl = {
    readFileSync: () => {
      throw new Error('ENOENT');
    },
    rmSync: (file) => {
      removed.push(file);
      throw new Error('EBUSY');
    },
  };
  const { deps } = setup({ settings: { engine: 'codex' }, run: () => ({ code: 0, stdout: '', stderr: '' }), extra: { fsImpl } });
  assert.deepEqual(await createPromptImprover(deps).improve('s1', 'x'), { ok: false, error: 'Codex: Codex gave back no answer.' });
  assert.equal(removed.length, 1);
  assert.match(removed[0], /axiboard-improver-[0-9a-f]+\.txt$/);
});

test('OpenCode: a helper session that cannot be hidden is said, and one that cannot be deleted is said with its reason', async () => {
  const { deps, calls, warned } = setup({
    settings: { engine: 'opencode' },
    extra: {
      hideSession: () => {
        throw new Error('no archive');
      },
    },
    run: (spec) => (spec.args[0] === 'run' ? OPENCODE_ANSWER : { code: 1, stdout: '', stderr: 'ERROR: no such session' }),
  });
  assert.equal((await createPromptImprover(deps).improve('s1', 'x')).text, 'From OpenCode');
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(
    calls.map((call) => call.args[0]),
    ['run', 'session'],
  );
  assert.equal(calls[1].cwd, os.homedir());
  assert.deepEqual(calls[1].env, { NO_COLOR: '1' });
  assert.deepEqual(warned, ['[prompt-improver] hide no archive', '[prompt-improver] opencode session delete ses_helper: no such session']);
});

test('OpenCode: a helper session that is deleted cleanly and a delete that fails are both over without a word of the run', async () => {
  const quiet = setup({ settings: { engine: 'opencode' }, run: (spec) => (spec.args[0] === 'run' ? OPENCODE_ANSWER : { code: 0, stdout: '', stderr: '' }) });
  assert.equal((await createPromptImprover(quiet.deps).improve('s1', 'x')).ok, true);
  const goneAfterTheRun = (spec) => {
    if (spec.args[0] === 'run') return OPENCODE_ANSWER;
    throw new Error('opencode is gone');
  };
  const failing = setup({ settings: { engine: 'opencode' }, run: goneAfterTheRun });
  assert.equal((await createPromptImprover(failing.deps).improve('s1', 'x')).ok, true);
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(failing.warned, ['[prompt-improver] cleanup opencode is gone']);
  assert.deepEqual(quiet.warned, []);
});

test('a run that fails with an error without words answers with the error itself', async () => {
  const { deps } = setup({
    run: () => {
      throw new Error('');
    },
  });
  assert.deepEqual(await createPromptImprover(deps).improve('s1', 'fix it'), { ok: false, error: 'Error' });
});
