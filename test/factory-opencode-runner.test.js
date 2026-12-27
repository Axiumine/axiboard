// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// opencode-runner.ts: a judge stage on OpenCode, over a fake shell runner that replays the stream of `opencode run --format json`.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { runOpenCodeStage } = require(srcPaths.file('factory/opencode-runner'));

const SENTINEL = 'sk-or-v1-SENTINEL-KEY-0123456789';
const SCHEMA = { type: 'object', properties: { decision: { type: 'string', enum: ['ACCEPT', 'REJECT'] } }, required: ['decision'], additionalProperties: false };
const SPEC = {
  provider: 'opencode',
  mode: 'judge',
  cwd: '/work',
  prompt: 'JUDGE THIS',
  model: 'openrouter/z-ai/glm-5.3:free',
  jsonSchema: JSON.stringify(SCHEMA),
  maxBudgetUsd: 1,
  addDirs: ['/jobs/j1'],
  env: { PATH: '/bin', GH_TOKEN: 'gh-secret' },
  launch: { shell: '/bin/zsh' },
  timeoutMs: 600_000,
  logFile: '/jobs/j1/log/intake.log',
};

const line = (object) => `${JSON.stringify(object)}\n`;
const start = line({ type: 'step_start', part: {} });
const text = (value) => line({ type: 'text', part: { text: value } });
const finish = (cost, reason = 'stop') => line({ type: 'step_finish', part: { reason, cost, tokens: { input: 10, output: 5, reasoning: 1, cache: { read: 2, write: 0 } } } });
const answer = (value, cost = 0.01) => start + text(typeof value === 'string' ? value : JSON.stringify(value)) + finish(cost);
const failure = (error) => start + line({ type: 'error', error });

/** A runner over scripted rounds: a round is a stream (a string) or an object for the shell's answer (stdout, code, flags, chunks). */
function setup({ rounds, key = SENTINEL, folder, spec = {}, deps = {} } = {}) {
  const calls = [];
  const logs = [];
  const scratch = { made: 0, removed: [] };
  const clock = { t: 1_000 };
  const shellRuns = [...rounds];
  const all = {
    run: async (shellSpec) => {
      calls.push(shellSpec);
      const next = shellRuns.shift();
      const round = typeof next === 'string' ? { stdout: next, chunks: [next] } : next;
      if (round.advance !== undefined) clock.t += round.advance;
      for (const chunk of round.chunks ?? []) shellSpec.onStdout?.(chunk);
      if (round.then) round.then(shellSpec);
      return { code: 0, stdout: '', stderr: '', timedOut: false, cancelled: false, ...round };
    },
    binary: () => '/usr/bin/opencode',
    appendLog: (file, chunk) => logs.push([file, chunk]),
    apiKey: async () => key,
    inspect: (cwd, allowed) => {
      calls.push({ inspected: [cwd, allowed] });
      return folder ?? { links: [], secrets: [], tooBig: false };
    },
    scratch: {
      make: () => {
        scratch.made += 1;
        return '/scratch/run1';
      },
      remove: (dir) => scratch.removed.push(dir),
    },
    newId: () => 'abc123',
    lease: async () => {
      throw new Error('a judge leases nothing');
    },
    now: () => clock.t,
    ...deps,
  };
  return { run: () => runOpenCodeStage({ ...SPEC, ...spec }, all), calls, logs, scratch, clock };
}

const shellCalls = (calls) => calls.filter((call) => call.cli === 'opencode');

test('a good run: the structured answer, the cost and tokens added up, the provider; the CLI gets the prompt, the schema and the private environment', async () => {
  const { run, calls, scratch } = setup({ rounds: [answer({ decision: 'ACCEPT' }, 0.0123)] });
  const result = await run();
  assert.deepEqual(result, {
    ok: true,
    structured: { decision: 'ACCEPT' },
    costUsd: 0.0123,
    sessionId: null,
    denials: [],
    durationMs: 0,
    error: null,
    timedOut: false,
    cancelled: false,
    provider: 'opencode',
    usage: { input: 10, cachedInput: 2, output: 5, reasoning: 1 },
    costEstimated: true,
  });
  assert.deepEqual(calls[0], { inspected: ['/work', ['/jobs/j1']] });
  const [shell] = shellCalls(calls);
  assert.equal(shell.binary, '/usr/bin/opencode');
  assert.deepEqual(shell.args, ['run', '--standalone', '--format', 'json', '--archived', '--title', 'factory stage', '--agent', 'build', '-m', 'openrouter/z-ai/glm-5.3:free', '--session', 'ses_abc123']);
  assert.ok(shell.stdin.startsWith('JUDGE THIS\n\nAnswer with one JSON object and nothing else'));
  assert.ok(shell.stdin.endsWith(SPEC.jsonSchema));
  assert.equal(shell.cwd, '/work');
  assert.deepEqual(shell.launch, { shell: '/bin/zsh' });
  assert.equal(shell.timeoutMs, 600_000);
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_api_key -- a made-up value of a test
  assert.equal(shell.env.OPENROUTER_API_KEY, SENTINEL);
  assert.equal(shell.env.OPENCODE_DB, '/scratch/run1/opencode.db');
  assert.equal(shell.env.XDG_CONFIG_HOME, '/scratch/run1/config');
  assert.equal(shell.env.XDG_DATA_HOME, '/scratch/run1/data');
  assert.equal(shell.env.OPENCODE_DISABLE_PROJECT_CONFIG, '1');
  assert.equal(shell.env.GH_TOKEN, undefined);
  assert.equal(shell.env.PATH, '/bin');
  assert.deepEqual(scratch.removed, ['/scratch/run1']);
});

test('the answer may come in a code fence or with words around it', async () => {
  for (const reply of ['```json\n{"decision":"ACCEPT"}\n```', '```\n{"decision":"ACCEPT"}\n```', '```JSON {"decision":"ACCEPT"}```', 'Here it is: {"decision":"ACCEPT"} done.', '  {"decision":"ACCEPT"}\n', 'x ```{"decision":"ACCEPT"}']) {
    const result = await setup({ rounds: [answer(reply)] }).run();
    assert.deepEqual(result.structured, { decision: 'ACCEPT' }, reply);
  }
});

test('an answer that is not valid gets one repair round in the same session, and the cost of both rounds is counted', async () => {
  const { run, calls } = setup({ rounds: [answer({ decision: 'MAYBE' }, 0.01), answer({ decision: 'REJECT' }, 0.02)] });
  const result = await run();
  assert.equal(result.ok, true);
  assert.deepEqual(result.structured, { decision: 'REJECT' });
  assert.ok(Math.abs(result.costUsd - 0.03) < 1e-12);
  assert.deepEqual(result.usage, { input: 20, cachedInput: 4, output: 10, reasoning: 2 });
  const [first, second] = shellCalls(calls);
  assert.deepEqual(second.args, first.args);
  assert.equal(second.env.OPENCODE_DB, first.env.OPENCODE_DB);
  assert.match(second.stdin, /^Your last answer cannot be used: decision must be one of ACCEPT, REJECT \(got "MAYBE"\)\. Answer again with one JSON object/);
  assert.ok(!second.stdin.includes('JUDGE THIS'));
});

test('no JSON at all is repaired the same way; a second failure fails the stage with the reason and the cost spent', async () => {
  const { run, calls } = setup({ rounds: [answer('I think it is fine.', 0.01), answer('still no json', 0.02)] });
  const result = await run();
  assert.equal(result.ok, false);
  assert.equal(result.structured, null);
  assert.equal(result.error, 'The answer is not valid: it is not a JSON object.');
  assert.ok(Math.abs(result.costUsd - 0.03) < 1e-12);
  assert.equal(result.errorKind, 'other');
  assert.match(shellCalls(calls)[1].stdin, /cannot be used: it is not a JSON object\./);
  assert.equal(shellCalls(calls).length, 2);
});

test('an error event ends the stage with the reason in plain words and its kind, whatever the exit code', async () => {
  const cases = [
    [{ type: 'provider.auth', status: 401, message: 'No auth' }, 'auth', /did not accept the key/],
    [{ type: 'provider.quota', status: 402, message: 'no credit' }, 'quota', /no credit left/],
    [{ type: 'provider.rate-limit', status: 429, message: 'slow down' }, 'rate', /limiting the requests/],
    [{ type: 'provider.no-route', message: 'Model unavailable' }, 'other', /does not know the model openrouter\/z-ai\/glm-5.3:free/],
    [{ type: 'provider.invalid-output', status: 200, message: 'bad stream' }, 'transient', /provider failed \(bad stream\)/],
  ];
  for (const [error, kind, message] of cases) {
    for (const code of [0, 1]) {
      const { run, calls } = setup({ rounds: [{ stdout: failure(error), code }] });
      const result = await run();
      assert.equal(result.ok, false);
      assert.equal(result.errorKind, kind);
      assert.match(result.error, message);
      assert.equal(result.provider, 'opencode');
      assert.equal(shellCalls(calls).length, 1);
    }
  }
});

test('a quota or rate limit tells the factory how long the provider asks to wait; others do not', async () => {
  const heard = [];
  const onLimit = (info) => heard.push(info);
  await setup({ rounds: [failure({ type: 'provider.free-limit', status: 429, message: 'limit', retryAfterMs: 4_430_000 })], deps: { onLimit } }).run();
  await setup({ rounds: [failure({ type: 'provider.rate-limit', status: 429, message: 'x' })], deps: { onLimit } }).run();
  await setup({ rounds: [failure({ type: 'provider.auth', status: 401, message: 'x' })], deps: { onLimit } }).run();
  await setup({ rounds: [failure({ type: 'provider.quota', status: 402, message: 'x' })] }).run();
  assert.deepEqual(heard, [
    { kind: 'quota', retryAfterMs: 4_430_000 },
    { kind: 'rate', retryAfterMs: null },
  ]);
});

/** A runner whose shell calls `script(shellSpec)` and answers as a killed run (cancelled). */
function killable(script) {
  const state = { stopped: 0, rounds: 0 };
  const deps = {
    run: async (shellSpec) => {
      state.rounds += 1;
      shellSpec.onKill(() => {
        state.stopped += 1;
      });
      const extra = script(shellSpec, state) ?? {};
      return { code: -1, stdout: '', stderr: '', timedOut: false, cancelled: true, ...extra };
    },
    binary: () => 'opencode',
    apiKey: async () => SENTINEL,
    inspect: () => ({ links: [], secrets: [], tooBig: false }),
    scratch: { make: () => '/s', remove: () => {} },
    newId: () => 'id',
    now: () => 0,
  };
  return { state, run: (spec = SPEC) => runOpenCodeStage(spec, deps) };
}

test('the run is stopped when the steps cost more than the budget, and the stage fails with what it spent', async () => {
  const { state, run } = killable((shell) => {
    shell.onStdout(start + finish(0.6, 'tool-calls'));
    assert.equal(state.stopped, 0);
    shell.onStdout(start + finish(0.6, 'tool-calls'));
    shell.onStdout(start + finish(0.6, 'tool-calls'));
  });
  const result = await run();
  assert.equal(state.stopped, 1);
  assert.equal(result.ok, false);
  assert.match(result.error, /^Stopped: the stage spent \$1\.8000, over its budget of \$1\./);
  assert.ok(Math.abs(result.costUsd - 1.8) < 1e-12);
  assert.equal(result.cancelled, false);
});

test('a second round counts what the first spent against the budget', async () => {
  const { state, run } = killable((shell, now) => {
    if (now.rounds === 1) {
      shell.onStdout(answer('no json', 0.9));
      return { code: 0, cancelled: false };
    }
    shell.onStdout(start + finish(0.2, 'tool-calls'));
    return {};
  });
  const result = await run();
  assert.equal(state.stopped, 1);
  assert.equal(state.rounds, 2);
  assert.match(result.error, /^Stopped: the stage spent \$1\.1000/);
});

test('timed out and cancelled runs say so, with the cost so far', async () => {
  const timed = await setup({ rounds: [{ chunks: [start + finish(0.1, 'tool-calls')], timedOut: true, code: -1 }] }).run();
  assert.equal(timed.ok, false);
  assert.equal(timed.timedOut, true);
  assert.equal(timed.errorKind, 'timeout');
  assert.equal(timed.error, 'Timed out after 600 seconds.');
  assert.equal(timed.costUsd, 0.1);
  const cancelled = await setup({ rounds: [{ cancelled: true, code: -1 }] }).run();
  assert.equal(cancelled.cancelled, true);
  assert.equal(cancelled.timedOut, false);
  assert.equal(cancelled.error, 'Cancelled.');
});

test('the second round gets the time that is left, and at least a second', async () => {
  const { run, calls } = setup({
    rounds: [
      { stdout: answer('no json'), chunks: [answer('no json')], advance: 590_000 },
      { stdout: answer({ decision: 'ACCEPT' }), advance: 20_000 },
    ],
  });
  await run();
  assert.deepEqual(
    shellCalls(calls).map((call) => call.timeoutMs),
    [600_000, 10_000],
  );
  const late = setup({ rounds: [{ stdout: answer('no json'), advance: 700_000 }, answer({ decision: 'ACCEPT' })] });
  await late.run();
  assert.equal(shellCalls(late.calls)[1].timeoutMs, 1000);
});

test('no result at all: the exit code and the end of stderr are said; events with no text are an empty answer', async () => {
  const none = await setup({ rounds: [{ code: 127, stderr: 'a\n\nzsh: command not found: opencode\n' }] }).run();
  assert.equal(none.error, 'No result from OpenCode (exit code 127). a zsh: command not found: opencode');
  const quiet = await setup({ rounds: [{ stdout: start + finish(0, 'stop') }] }).run();
  assert.equal(quiet.error, 'OpenCode gave no answer.');
});

test('a stream the shell collected but did not hand over live is read from its stdout', async () => {
  const result = await setup({ rounds: [{ stdout: answer({ decision: 'ACCEPT' }) }] }).run();
  assert.equal(result.ok, true);
});

test('the log gets the stream as it comes; no log file or no log function means no log, and the key never reaches it', async () => {
  const echo = failure({ type: 'provider.auth', status: 401, message: `bad key ${SENTINEL}` });
  const withLog = setup({ rounds: [{ chunks: [echo], stdout: echo }] });
  const result = await withLog.run();
  assert.equal(withLog.logs.length, 1);
  assert.equal(withLog.logs[0][0], '/jobs/j1/log/intake.log');
  assert.ok(!withLog.logs[0][1].includes(SENTINEL));
  assert.ok(withLog.logs[0][1].includes('[key]'));
  assert.ok(!result.error.includes(SENTINEL));
  const noFile = setup({ rounds: [answer({ decision: 'ACCEPT' })], spec: { logFile: undefined } });
  await noFile.run();
  assert.deepEqual(noFile.logs, []);
  const noFunction = setup({ rounds: [{ chunks: [answer({ decision: 'ACCEPT' })] }], deps: { appendLog: undefined } });
  assert.equal((await noFunction.run()).ok, true);
});

test('a sentinel key reaches only the environment of the run: not the arguments, the config, the stdin, the log, the result or the errors', async () => {
  const rounds = [{ chunks: [answer({ decision: 'MAYBE' })] }, { chunks: [failure({ type: 'unknown', message: `stop ${SENTINEL} now` })] }];
  const { run, calls, logs } = setup({ rounds });
  const result = await run();
  for (const shell of shellCalls(calls)) {
    const { OPENROUTER_API_KEY: kept, ...others } = shell.env;
    assert.equal(kept, SENTINEL);
    assert.ok(!JSON.stringify([shell.args, shell.stdin, shell.cwd, shell.binary, others]).includes(SENTINEL));
  }
  assert.ok(!JSON.stringify(logs).includes(SENTINEL));
  assert.ok(!JSON.stringify(result).includes(SENTINEL));
  assert.match(result.error, /\[key]/);
});

test('a missing model, a model of another provider or a missing key never starts a run', async () => {
  const none = (extra) => setup({ rounds: [], ...extra });
  assert.match((await none({ spec: { model: '' } }).run()).error, /Choose a model for OpenCode/);
  assert.match((await none({ spec: { model: 'anthropic/claude' } }).run()).error, /runs only OpenRouter models/);
  const keyless = await none({ key: null }).run();
  assert.equal(keyless.error, 'Save an OpenRouter key in the factory settings first.');
  assert.equal(keyless.errorKind, 'auth');
  assert.equal(keyless.provider, 'opencode');
  const unreadable = await none({ key: null, deps: { keyUnreadable: () => true } }).run();
  assert.match(unreadable.error, /^The saved OpenRouter key cannot be read on this computer .* save it again in the factory settings\.$/);
  assert.equal(unreadable.errorKind, 'auth');
  const both = await none({ key: null, spec: { model: 'x' } }).run();
  assert.equal(both.errorKind, 'other');
});

test('the log starts at the first JSON line: the banner of the login shell is left out, in every round, and the key stays out of what is kept', async () => {
  const banner = 'Welcome to host-1\nip: 10.0.0.1\n';
  const first = answer({ decision: 'ACCEPT' });
  const split = setup({ rounds: [{ chunks: [banner, first.slice(0, 20), first.slice(20)], stdout: first }] });
  assert.equal((await split.run()).ok, true);
  assert.equal(split.logs.map(([, chunk]) => chunk).join(''), first);
  const echo = failure({ type: 'provider.auth', status: 401, message: `bad key ${SENTINEL}` });
  const keyed = setup({ rounds: [{ chunks: [`${banner}${echo}`], stdout: echo }] });
  await keyed.run();
  assert.ok(keyed.logs.every(([, chunk]) => !chunk.includes(SENTINEL) && !chunk.includes('Welcome')));
  assert.ok(keyed.logs.some(([, chunk]) => chunk.includes('[key]')));
});

test('a folder too big to check for links, or a failure of the run itself, ends the stage in plain words and the scratch folder is removed', async () => {
  const big = setup({ rounds: [], folder: { links: [], secrets: [], tooBig: true } });
  const bigResult = await big.run();
  assert.match(bigResult.error, /too big to check for links/);
  assert.deepEqual(big.scratch.removed, ['/scratch/run1']);
  const broken = setup({
    rounds: [],
    deps: {
      scratch: {
        make: () => {
          throw new Error('disk full');
        },
        remove: () => {
          throw new Error('never');
        },
      },
    },
  });
  assert.equal((await broken.run()).error, 'OpenCode could not run: disk full');
  const stuck = setup({
    rounds: [answer({ decision: 'ACCEPT' })],
    deps: {
      scratch: {
        make: () => '/s',
        remove: () => {
          throw new Error('busy');
        },
      },
    },
  });
  assert.equal((await stuck.run()).ok, true);
  const crashed = setup({
    rounds: [],
    deps: {
      run: async () => {
        throw new Error('spawn failed');
      },
    },
  });
  assert.equal((await crashed.run()).error, 'OpenCode could not run: spawn failed');
  assert.deepEqual(crashed.scratch.removed, ['/scratch/run1']);
  const badSchema = await setup({ rounds: [], spec: { jsonSchema: 'not json' } }).run();
  assert.match(badSchema.error, /^OpenCode could not run: /);
});

test('the denials of the rules and the folder scan reach the rules; a link in the folder is denied', async () => {
  const denied = line({ type: 'tool_use', part: { tool: 'read', state: { status: 'error', error: 'Permission denied: external_directory', input: { path: '../x' } } } });
  const { run, calls } = setup({ rounds: [start + denied + text('{"decision":"ACCEPT"}') + finish(0)], folder: { links: ['out'], secrets: ['.env'], tooBig: false } });
  const result = await run();
  assert.deepEqual(result.denials, ['read: ../x']);
  const config = JSON.parse(shellCalls(calls)[0].env.OPENCODE_CONFIG_CONTENT);
  assert.ok(config.permissions.some((rule) => rule.resource === 'out' && rule.effect === 'deny'));
  assert.ok(!config.permissions.some((rule) => rule.action === 'grep'));
});

test('the caller can stop the run: its onKill gets the function that kills the shell', async () => {
  let handed = null;
  const { run } = setup({
    rounds: [{ then: (shell) => shell.onKill(() => 'killed'), stdout: answer({ decision: 'ACCEPT' }) }],
    spec: {
      onKill: (kill) => {
        handed = kill;
      },
    },
  });
  await run();
  assert.equal(handed(), 'killed');
});
