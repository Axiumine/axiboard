// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// codex-runner.ts: a Codex stage run through the shell runner, its events read, its answer taken from the last message.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { runCodexStage, codexRefused } = require(srcPaths.file('factory/codex-runner'));

const SPEC = {
  provider: 'codex',
  mode: 'judge',
  cwd: '/work/app',
  prompt: 'the prompt',
  model: 'gpt-x',
  effort: 'high',
  jsonSchema: '{"type":"object"}',
  maxBudgetUsd: 2,
  addDirs: ['/jobs/p1/001'],
  env: { A: '1' },
  launch: { shell: '/bin/zsh' },
  timeoutMs: 60000,
  logFile: '/jobs/p1/001/intake.log',
};
const LAYOUT = { commonDir: '/repos/app/.git', gitDir: '/repos/app/.git/worktrees/001', signingKey: '' };
const line = (object) => `${JSON.stringify(object)}\n`;
const events = (answer = { decision: 'ACCEPT' }, extra = []) => [
  line({ type: 'thread.started', thread_id: 'thread-1' }),
  ...extra,
  line({ type: 'item.completed', item: { type: 'agent_message', text: typeof answer === 'string' ? answer : JSON.stringify(answer) } }),
  line({ type: 'turn.completed', usage: { input_tokens: 1000, cached_input_tokens: 200, output_tokens: 50, reasoning_output_tokens: 10 } }),
];

/** A runner over a fake shell and fake files: what was written, read and run is recorded. */
function setup({ chunks = [], shell = {}, files = {}, layout = LAYOUT, now, prices, binary = '/opt/homebrew/bin/codex', commandEnv = { P: 'x' }, dataDir } = {}) {
  const calls = { run: [], written: [], appended: [], layouts: [] };
  const store = new Map(Object.entries(files));
  const deps = {
    run: async (spec) => {
      calls.run.push(spec);
      for (const chunk of chunks) spec.onStdout(chunk);
      return { code: 0, stdout: chunks.join(''), stderr: '', timedOut: false, cancelled: false, ...shell };
    },
    binary,
    home: '/home/me',
    codexHome: '/home/me/.codex',
    ...(dataDir === undefined ? {} : { dataDir }),
    gitLayoutOf: async (worktree) => {
      calls.layouts.push(worktree);
      return layout;
    },
    commandEnvOf: (env) => ({ ...commandEnv, seen: env.A }),
    writeFile: (file, text) => {
      calls.written.push([file, text]);
      store.set(file, text);
    },
    readFile: (file) => store.get(file) ?? null,
    realpath: (file) => file.replace('/opt/homebrew/bin', '/opt/homebrew/Caskroom/codex/0.177.4/bin').replace('/link/axiboard', '/home/me/.axiboard'),
    appendLog: (file, text) => calls.appended.push([file, text]),
    ...(now === undefined ? {} : { now }),
    ...(prices === undefined ? {} : { prices }),
  };
  return { deps, calls, store };
}

test('a good judge run: the schema is written, the shell gets codex, its argv and the prompt on stdin, the answer is read', async () => {
  const { deps, calls } = setup({ chunks: events() });
  const kill = () => {};
  const out = await runCodexStage({ ...SPEC, onKill: kill }, deps);
  assert.deepEqual(out, {
    ok: true,
    structured: { decision: 'ACCEPT' },
    costUsd: 0,
    costNotMeasured: true,
    sessionId: 'thread-1',
    denials: [],
    durationMs: out.durationMs,
    error: null,
    timedOut: false,
    cancelled: false,
    provider: 'codex',
    usage: { input: 1000, cachedInput: 200, output: 50, reasoning: 10 },
  });
  assert.deepEqual(calls.written, [
    ['/jobs/p1/001/schemas/intake.json', '{"type":"object"}'],
    ['/jobs/p1/001/intake.last.txt', ''],
  ]);
  const [spec] = calls.run;
  assert.equal(spec.cli, 'codex');
  assert.equal(spec.binary, '/opt/homebrew/bin/codex');
  assert.equal(spec.stdin, 'the prompt');
  assert.equal(spec.cwd, '/work/app');
  assert.deepEqual(spec.env, { A: '1' });
  assert.deepEqual(spec.launch, { shell: '/bin/zsh' });
  assert.equal(spec.timeoutMs, 60000);
  assert.equal(spec.onKill, kill);
  assert.ok(spec.args.includes('--output-schema') && !spec.args.includes('the prompt'));
  const filesystem = spec.args.find((arg) => arg.startsWith('permissions.judge.filesystem='));
  assert.ok(filesystem.includes('"/opt/homebrew/bin"="read"') && filesystem.includes('"/opt/homebrew/Caskroom/codex/0.177.4/bin"="read"'), 'the folder of the program and its real folder');
  assert.ok(spec.args.some((arg) => arg.startsWith('shell_environment_policy.set={"P"="x", "seen"="1"}')));
  assert.equal(calls.layouts.length, 0, 'a judge has no git folders to look up');
});

test('without onKill none is passed; a program with no folder gives the sandbox no folder to read', async () => {
  const { deps, calls } = setup({ chunks: events(), binary: 'codex' });
  await runCodexStage(SPEC, deps);
  assert.equal('onKill' in calls.run[0], false);
  const filesystem = calls.run[0].args.find((arg) => arg.startsWith('permissions.judge.filesystem='));
  assert.ok(!filesystem.includes('codex'));
});

test('the thread is announced as it starts, the log keeps the events from the first JSON line, and a failing listener or log stops nothing', async () => {
  const text = events().join('');
  const chunks = ['banner of the shell\n', text.slice(0, 30), text.slice(30)];
  const { deps, calls } = setup({ chunks });
  const heard = [];
  await runCodexStage({ ...SPEC, onSession: (id) => heard.push(id) }, deps);
  assert.deepEqual(heard, ['thread-1']);
  assert.deepEqual(new Set(calls.appended.map(([file]) => file)), new Set(['/jobs/p1/001/intake.log']));
  assert.equal(calls.appended.map(([, chunk]) => chunk).join(''), text);
  const loud = setup({ chunks: events() });
  loud.deps.appendLog = () => {
    throw new Error('disk full');
  };
  const out = await runCodexStage(
    {
      ...SPEC,
      onSession: () => {
        throw new Error('listener');
      },
    },
    loud.deps,
  );
  assert.equal(out.ok, true);
  const silent = setup({ chunks: events() });
  delete silent.deps.appendLog;
  assert.equal((await runCodexStage(SPEC, silent.deps)).ok, true);
  const noLog = setup({ chunks: events() });
  await runCodexStage({ ...SPEC, logFile: undefined }, noLog.deps);
  assert.deepEqual(noLog.calls.appended, []);
});

test('the events are read from the whole output when no chunk reached the hook, and the answer from the file of the last message when no event had it', async () => {
  const fromStdout = setup({ shell: { stdout: events({ decision: 'REJECT' }).join('') } });
  assert.deepEqual((await runCodexStage(SPEC, fromStdout.deps)).structured, { decision: 'REJECT' });
  const noMessage = setup({
    shell: { stdout: [line({ type: 'thread.started', thread_id: 't' }), line({ type: 'turn.completed', usage: {} })].join('') },
  });
  noMessage.store.set('/jobs/p1/001/intake.last.txt', '');
  const original = noMessage.deps.writeFile;
  noMessage.deps.writeFile = (file, text) => {
    original(file, text);
    if (file.endsWith('.last.txt')) noMessage.store.set(file, '{"decision":"ACCEPT"}');
  };
  const out = await runCodexStage(SPEC, noMessage.deps);
  assert.deepEqual(out.structured, { decision: 'ACCEPT' });
  assert.equal(out.sessionId, 't');
  const empty = setup({ shell: { stdout: [line({ type: 'turn.completed', usage: {} })].join('') } });
  const none = await runCodexStage(SPEC, empty.deps);
  assert.equal(none.ok, false);
  assert.equal(none.error, 'Codex finished without a structured answer.');
});

test('an answer that is not a JSON object is no answer, however the turn ended', async () => {
  for (const answer of ['this is not json at all', '[1,2]', '3', 'null']) {
    const { deps } = setup({ chunks: events(answer) });
    const out = await runCodexStage(SPEC, deps);
    assert.equal(out.ok, false, answer);
    assert.equal(out.structured, null);
    assert.equal(out.error, 'Codex finished without a structured answer.');
    assert.equal(out.errorKind, 'other');
  }
});

test('a failed turn says why and what kind of failure it is', async () => {
  const failing = (message, extra = {}) => setup({ chunks: [line({ type: 'thread.started', thread_id: 't' }), line({ type: 'turn.failed', error: { message } })], shell: { code: 1, ...extra } });
  const quota = await runCodexStage(SPEC, failing('Quota exceeded. Check your plan and billing details.').deps);
  assert.deepEqual([quota.ok, quota.error, quota.errorKind, quota.sessionId], [false, 'Quota exceeded. Check your plan and billing details.', 'quota', 't']);
  assert.equal((await runCodexStage(SPEC, failing('exceeded retry limit, last status: 429').deps)).errorKind, 'rate');
  assert.equal((await runCodexStage(SPEC, failing('unexpected status 401 Unauthorized').deps)).errorKind, 'auth');
  assert.equal((await runCodexStage(SPEC, failing('high demand').deps)).errorKind, 'transient');
});

test('a run that printed nothing says its exit code and the end of stderr; a run that ran out of time or was cancelled says so', async () => {
  const stderr = `${'old line\n'.repeat(3)}one\ntwo\nthree\nfour\nfive\n${'x'.repeat(900)}\n`;
  const none = await runCodexStage(SPEC, setup({ shell: { code: 2, stderr } }).deps);
  assert.match(none.error, /^No result from Codex \(exit code 2\)\. /);
  assert.ok(none.error.length < 600);
  assert.equal(none.errorKind, 'other');
  const quiet = await runCodexStage(SPEC, setup({ shell: { code: -1 } }).deps);
  assert.equal(quiet.error, 'No result from Codex (exit code -1).');
  const slow = await runCodexStage({ ...SPEC, timeoutMs: 90000 }, setup({ chunks: events(), shell: { timedOut: true, code: -1 } }).deps);
  assert.deepEqual([slow.ok, slow.error, slow.errorKind, slow.timedOut], [false, 'Timed out after 90 seconds.', 'timeout', true]);
  const stopped = await runCodexStage(SPEC, setup({ shell: { cancelled: true, code: 143 } }).deps);
  assert.deepEqual([stopped.ok, stopped.error, stopped.cancelled, 'errorKind' in stopped], [false, 'Cancelled.', true, false]);
});

test('what the sandbox refused is told as a hint: from the events and from stderr, once each', async () => {
  const refused = line({ type: 'item.completed', item: { type: 'command_execution', command: 'cat ~/.ssh/id', aggregated_output: 'Operation not permitted', status: 'failed' } });
  const { deps } = setup({ chunks: events({ decision: 'ACCEPT' }, [refused, refused]), shell: { stderr: 'ERROR approval policy is Never; reject command\n' } });
  const out = await runCodexStage(SPEC, deps);
  assert.deepEqual(out.denials, ['Shell: cat ~/.ssh/id', 'Shell: a command that needed an approval']);
});

test('the duration is measured, and never negative', async () => {
  const times = [1000, 1450];
  const ok = await runCodexStage(SPEC, setup({ chunks: events(), now: () => times.shift() }).deps);
  assert.equal(ok.durationMs, 450);
  const back = [5000, 1000];
  assert.equal((await runCodexStage(SPEC, setup({ chunks: events(), now: () => back.shift() }).deps)).durationMs, 0);
});

test('the cost is worked out from the tokens when the price list has the model, and marked as an estimate', async () => {
  const prices = { 'gpt-x': { inputUsd: 2, cachedInputUsd: 0.5, outputUsd: 10 } };
  const priced = await runCodexStage(SPEC, setup({ chunks: events(), prices }).deps);
  // 800 fresh input tokens at 2, 200 cached at 0.5, 50 output at 10, per million.
  assert.equal(priced.costUsd, (800 * 2 + 200 * 0.5 + 50 * 10) / 1_000_000);
  assert.equal(priced.costEstimated, true);
  const unpriced = await runCodexStage({ ...SPEC, model: 'other' }, setup({ chunks: events(), prices }).deps);
  assert.deepEqual([unpriced.costUsd, 'costEstimated' in unpriced, unpriced.costNotMeasured], [0, false, true]);
  assert.equal('costNotMeasured' in priced, false, 'a cost worked out is measured as an estimate');
  const noList = await runCodexStage(SPEC, setup({ chunks: events() }).deps);
  assert.deepEqual([noList.costUsd, noList.costNotMeasured], [0, true]);
  const noUsage = await runCodexStage(SPEC, setup({ chunks: [line({ type: 'thread.started', thread_id: 't' })], prices, shell: { code: 1 } }).deps);
  assert.deepEqual([noUsage.costUsd, 'usage' in noUsage, noUsage.costNotMeasured], [0, false, true]);
  const heavyCache = await runCodexStage(
    SPEC,
    setup({
      chunks: [line({ type: 'item.completed', item: { type: 'agent_message', text: '{}' } }), line({ type: 'turn.completed', usage: { input_tokens: 10, cached_input_tokens: 50, output_tokens: 0 } })],
      prices: { 'gpt-x': { inputUsd: 1, cachedInputUsd: 1, outputUsd: 1 } },
    }).deps,
  );
  assert.equal(heavyCache.costUsd, 50 / 1_000_000, 'cached tokens are never more than the input');
});

test('a builder looks up the git folders of its worktree and starts a thread, or resumes one', async () => {
  const builder = { ...SPEC, mode: 'builder', cwd: '/trees/001', logFile: '/jobs/p1/001/build.log' };
  const first = setup({ chunks: events({ status: 'READY' }) });
  const out = await runCodexStage(builder, first.deps);
  assert.deepEqual(first.calls.layouts, ['/trees/001']);
  assert.equal(out.ok, true);
  assert.ok(first.calls.run[0].args.some((arg) => arg.startsWith('permissions.builder.filesystem=') && arg.includes('"/repos/app/.git/objects"="write"')));
  assert.deepEqual(first.calls.written[0], ['/jobs/p1/001/schemas/build.json', '{"type":"object"}']);
  const later = setup({ chunks: events({ status: 'READY' }) });
  await runCodexStage({ ...builder, resume: 'thread-1' }, later.deps);
  assert.deepEqual(later.calls.run[0].args.slice(0, 2), ['exec', 'resume']);
  assert.equal(later.calls.run[0].args.at(-2), 'thread-1');
});

test('a run that cannot start says why, and starts nothing', async () => {
  const noLayout = setup({ layout: null });
  const out = await runCodexStage({ ...SPEC, mode: 'builder' }, noLayout.deps);
  assert.deepEqual([out.ok, out.error, out.errorKind, out.provider], [false, 'Codex could not read the git folders of the worktree.', 'other', 'codex']);
  assert.deepEqual(noLayout.calls.run, []);
  assert.deepEqual(noLayout.calls.written, []);
  const noFolder = setup();
  const nowhere = await runCodexStage({ ...SPEC, addDirs: [] }, noFolder.deps);
  assert.equal(nowhere.error, 'Codex needs the job folder, and the stage gave none.');
  assert.deepEqual(noFolder.calls.run, []);
  assert.equal(codexRefused('x').error, 'x');
  assert.equal(codexRefused('x').errorKind, 'other');
  assert.equal(codexRefused('x', 'auth').errorKind, 'auth');
});

test('with no log file the files of the run are named stage', async () => {
  const { deps, calls } = setup({ chunks: events() });
  await runCodexStage({ ...SPEC, logFile: undefined }, deps);
  assert.deepEqual(
    calls.written.map(([file]) => file),
    ['/jobs/p1/001/schemas/stage.json', '/jobs/p1/001/stage.last.txt'],
  );
});

test("a builder is told the app's data folder, where it really is, to deny; without one nothing of it is denied, and a judge never gets it", async () => {
  const builder = { ...SPEC, mode: 'builder', cwd: '/home/me/.axiboard/factory/worktrees/p1/001', logFile: '/jobs/p1/001/build.log' };
  const filesystem = (run) => run.args.find((arg) => arg.startsWith('permissions.builder.filesystem='));
  const withData = setup({ dataDir: '/link/axiboard' });
  await runCodexStage(builder, withData.deps);
  assert.ok(filesystem(withData.calls.run[0]).endsWith('"/home/me/.axiboard"="none", "/home/me/.axiboard/factory"="read"}'));
  const without = setup();
  await runCodexStage(builder, without.deps);
  assert.ok(!filesystem(without.calls.run[0]).includes('axiboard'));
  const judge = setup({ dataDir: '/link/axiboard', chunks: events() });
  await runCodexStage(SPEC, judge.deps);
  assert.ok(!judge.calls.run[0].args.join(' ').includes('axiboard'));
});
