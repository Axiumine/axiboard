// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// claude-runner.ts: a stage run through the shell runner, its stream-json read, its log written.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { runClaudeStage } = require(srcPaths.file('factory/claude-runner'));

const SPEC = {
  mode: 'judge',
  cwd: '/work',
  prompt: 'the prompt',
  model: 'opus',
  jsonSchema: '{}',
  maxBudgetUsd: 2,
  addDirs: [],
  env: { A: '1' },
  launch: { shell: '/bin/zsh' },
  timeoutMs: 60000,
};
const line = (object) => `${JSON.stringify(object)}\n`;
const RESULT = {
  type: 'result',
  subtype: 'success',
  is_error: false,
  structured_output: { decision: 'ACCEPT' },
  total_cost_usd: 0.25,
  session_id: 'sess-1',
  duration_ms: 4200,
  permission_denials: [{ tool_name: 'Bash', tool_input: { command: 'git push' } }, { tool_name: 'Write', tool_input: { file_path: '/x' } }, { tool_input: {} }, { tool_name: 'Read', tool_input: 'x' }, 'junk'],
};

/** A shell runner that replays chunks through onStdout (when asked) and answers with `shell`. */
function fakeRun({ chunks = [], ...shell }) {
  const calls = [];
  const run = async (spec) => {
    calls.push(spec);
    for (const chunk of chunks) spec.onStdout(chunk);
    return { code: 0, stdout: chunks.join(''), stderr: '', timedOut: false, cancelled: false, ...shell };
  };
  return { run, calls };
}

test('a good run: the shell gets the program, the flags and the prompt on stdin, the result is read', async () => {
  const { run, calls } = fakeRun({ stdout: `not json\n${line({ type: 'system' })}${line(RESULT)}` });
  const kill = () => {};
  const out = await runClaudeStage({ ...SPEC, onKill: kill }, { run, binary: '/bin/claude' });
  assert.deepEqual(out, {
    ok: true,
    structured: { decision: 'ACCEPT' },
    costUsd: 0.25,
    sessionId: 'sess-1',
    denials: ['Bash: git push', 'Write', 'unknown tool', 'Read'],
    durationMs: 4200,
    error: null,
    timedOut: false,
    cancelled: false,
  });
  const [spec] = calls;
  assert.equal(spec.cli, 'claude');
  assert.equal(spec.binary, '/bin/claude');
  assert.equal(spec.stdin, 'the prompt');
  assert.equal(spec.cwd, '/work');
  assert.deepEqual(spec.env, { A: '1' });
  assert.deepEqual(spec.launch, { shell: '/bin/zsh' });
  assert.equal(spec.timeoutMs, 60000);
  assert.equal(spec.onKill, kill);
  assert.ok(spec.args.includes('--output-format') && !spec.args.includes('the prompt'));
});

test('without onKill none is passed, and a result with no extras has zero cost, no session and no denials', async () => {
  const { run, calls } = fakeRun({ stdout: line({ type: 'result', is_error: false, structured_output: {}, total_cost_usd: 'x', duration_ms: null, permission_denials: 'no' }) });
  const out = await runClaudeStage(SPEC, { run, binary: 'claude' });
  assert.equal('onKill' in calls[0], false);
  assert.deepEqual([out.ok, out.costUsd, out.sessionId, out.denials, out.durationMs], [true, 0, null, [], 0]);
});

test('the last result wins, lines split across chunks are joined, and every chunk goes to the log', async () => {
  const first = line({ ...RESULT, session_id: 'old' });
  const second = line({ ...RESULT, session_id: 'new' });
  const text = `${first}garbage\n${second}`;
  const chunks = [text.slice(0, 20), text.slice(20, first.length + 5), text.slice(first.length + 5)];
  const { run } = fakeRun({ chunks, stdout: '' });
  const log = [];
  const out = await runClaudeStage({ ...SPEC, logFile: '/jobs/build.log' }, { run, binary: 'claude', appendLog: (file, chunk) => log.push([file, chunk]) });
  assert.equal(out.sessionId, 'new');
  assert.deepEqual(
    log.map(([file]) => file),
    log.map(() => '/jobs/build.log'),
  );
  assert.equal(log.map(([, chunk]) => chunk).join(''), text, 'what is written, put together, is the stream');
});

test('a result line that ends without a newline is still read', async () => {
  const { run } = fakeRun({ chunks: [JSON.stringify(RESULT)], stdout: '' });
  assert.equal((await runClaudeStage(SPEC, { run, binary: 'claude' })).ok, true);
});

test('the live result survives a stdout the shell runner cut short', async () => {
  const { run } = fakeRun({ chunks: [line(RESULT)], stdout: 'cut' });
  assert.equal((await runClaudeStage(SPEC, { run, binary: 'claude' })).sessionId, 'sess-1');
});

test('nothing is logged without a log file or without an appender, and a failing appender does not stop the run', async () => {
  const chunks = [line(RESULT)];
  const seen = [];
  const append = (file, chunk) => seen.push([file, chunk]);
  await runClaudeStage(SPEC, { run: fakeRun({ chunks }).run, binary: 'claude', appendLog: append });
  await runClaudeStage({ ...SPEC, logFile: '/l' }, { run: fakeRun({ chunks }).run, binary: 'claude' });
  assert.deepEqual(seen, []);
  const broken = () => {
    throw new Error('disk full');
  };
  const out = await runClaudeStage({ ...SPEC, logFile: '/l' }, { run: fakeRun({ chunks }).run, binary: 'claude', appendLog: broken });
  assert.equal(out.ok, true);
});

test('a timeout and a cancel are named, with nothing else needed', async () => {
  const timed = await runClaudeStage({ ...SPEC, timeoutMs: 90000 }, { run: fakeRun({ timedOut: true, code: -1 }).run, binary: 'claude' });
  assert.deepEqual([timed.ok, timed.timedOut, timed.error], [false, true, 'Timed out after 90 seconds.']);
  const cancelled = await runClaudeStage(SPEC, { run: fakeRun({ cancelled: true, code: 143 }).run, binary: 'claude' });
  assert.deepEqual([cancelled.ok, cancelled.cancelled, cancelled.error], [false, true, 'Cancelled.']);
});

test('no result: the exit code and the end of stderr say why', async () => {
  const stderr = ['one', 'two', '', 'three', 'four', 'five', 'six'].join('\n');
  const out = await runClaudeStage(SPEC, { run: fakeRun({ code: 2, stderr }).run, binary: 'claude' });
  assert.equal(out.error, 'No result from the CLI (exit code 2). two three four five six');
  assert.deepEqual([out.costUsd, out.sessionId, out.denials, out.durationMs], [0, null, [], 0]);
  const quiet = await runClaudeStage(SPEC, { run: fakeRun({ code: -1 }).run, binary: 'claude' });
  assert.equal(quiet.error, 'No result from the CLI (exit code -1).');
  const long = await runClaudeStage(SPEC, { run: fakeRun({ stderr: 'x'.repeat(900) }).run, binary: 'claude' });
  assert.equal(long.error, `No result from the CLI (exit code 0). ${'x'.repeat(500)}`);
});

test('an error the CLI reports comes with its subtype and its text', async () => {
  const error = (extra) => runClaudeStage(SPEC, { run: fakeRun({ stdout: line({ type: 'result', is_error: true, ...extra }) }).run, binary: 'claude' });
  assert.equal((await error({ subtype: 'error_max_budget_usd', result: ' Budget reached. ' })).error, 'error_max_budget_usd: Budget reached.');
  assert.equal((await error({ subtype: 'error_during_execution' })).error, 'error_during_execution');
  assert.equal((await error({ subtype: 'success', result: 'API error' })).error, 'API error');
  assert.equal((await error({})).error, 'The CLI reported an error.');
  assert.equal((await error({ subtype: 'error_max_structured_output_retries' })).error, 'The model could not give its answer in the required shape after several tries.');
  const out = await error({ subtype: 'error_max_budget_usd', structured_output: { a: 1 }, total_cost_usd: 3 });
  assert.deepEqual([out.ok, out.structured, out.costUsd], [false, { a: 1 }, 3]);
});

test('a result without a structured object is not ok', async () => {
  for (const structured_output of [undefined, null, 'text', ['a']]) {
    const out = await runClaudeStage(SPEC, { run: fakeRun({ stdout: line({ type: 'result', is_error: false, structured_output }) }).run, binary: 'claude' });
    assert.deepEqual([out.ok, out.structured, out.error], [false, null, 'The CLI finished without a structured output.']);
  }
});

test('a timeout wins over a result that came too late to count as an answer', async () => {
  const out = await runClaudeStage(SPEC, { run: fakeRun({ timedOut: true, stdout: line({ type: 'result', is_error: true }) }).run, binary: 'claude' });
  assert.equal(out.error, 'Timed out after 60 seconds.');
});

/** What a run wrote into the log, from the chunks the shell gave. */
async function logged(chunks) {
  const log = [];
  await runClaudeStage({ ...SPEC, logFile: '/l' }, { run: fakeRun({ chunks, stdout: '' }).run, binary: 'claude', appendLog: (_file, chunk) => log.push(chunk) });
  return log.join('');
}

test('the log starts at the first line that is JSON: the banner of the login shell is left out', async () => {
  const banner = 'Welcome to host-1\nip: 10.0.0.1\n42\n"just a string"\n';
  const stream = line({ type: 'system' }) + line(RESULT);
  assert.equal(await logged([banner + stream]), stream);
  assert.equal(await logged([banner, stream]), stream);
});

test('a banner and a line cut at any place of the chunks: the log still starts at the first JSON line', async () => {
  const banner = 'Last login: today\nhello\n';
  const stream = line({ type: 'system', n: 1 }) + line(RESULT);
  const text = banner + stream;
  for (let cut = 1; cut < text.length; cut += 1) assert.equal(await logged([text.slice(0, cut), text.slice(cut)]), stream, `cut at ${cut}`);
});

test('a first JSON line that has no newline yet starts the log, and what follows is written as it comes', async () => {
  const first = JSON.stringify({ type: 'system' });
  assert.equal(await logged(['banner\n', first]), first);
  assert.equal(await logged(['banner\n', first, '\n', 'tail', ' more']), `${first}\ntail more`);
});

test('a stdout with no JSON line leaves the log empty and the run still has no result', async () => {
  const log = [];
  const out = await runClaudeStage({ ...SPEC, logFile: '/l' }, { run: fakeRun({ chunks: ['only a banner\n', 'and a prompt $ '], stdout: '', code: 1 }).run, binary: 'claude', appendLog: (_file, chunk) => log.push(chunk) });
  assert.deepEqual(log, []);
  assert.equal(out.ok, false);
});

const LIMIT = { type: 'result', subtype: 'success', is_error: true, result: "You've hit your limit \u00b7 resets 3pm", structured_output: null, total_cost_usd: 0.01 };

test('a run that stops on a usage limit says quota, with the time the limit ends when the CLI gives it', async () => {
  const { run } = fakeRun({ stdout: line(LIMIT) });
  const out = await runClaudeStage(SPEC, { run, binary: 'claude', now: () => Date.parse('2026-12-18T10:00:00.000Z') });
  assert.equal(out.ok, false);
  assert.equal(out.errorKind, 'quota');
  assert.equal(out.resetsAt, '2026-12-18T15:00:00.000Z');
  assert.match(out.error, /hit your limit/);
});

test('a missing login, a rate limit and an overloaded service are told apart, from the result or from stderr', async () => {
  const kind = async (shell) => (await runClaudeStage(SPEC, { run: fakeRun(shell).run, binary: 'claude' })).errorKind;
  assert.equal(await kind({ stdout: line({ ...LIMIT, result: 'Invalid API key \u00b7 Please run /login' }) }), 'auth');
  assert.equal(await kind({ stdout: line({ ...LIMIT, result: 'API Error: 429 rate_limit_error' }) }), 'rate');
  assert.equal(await kind({ stdout: line({ ...LIMIT, result: 'API Error: 529 overloaded_error' }) }), 'transient');
  assert.equal(await kind({ code: 1, stdout: '', stderr: 'Not logged in \u00b7 Please run /login' }), 'auth');
  assert.equal(await kind({ stdout: line({ ...LIMIT, result: 'it failed' }) }), undefined);
});

test('a timeout, a cancel and a good answer carry no kind, whatever their text says', async () => {
  const timedOut = await runClaudeStage(SPEC, { run: fakeRun({ stdout: line(LIMIT), timedOut: true }).run, binary: 'claude' });
  const cancelled = await runClaudeStage(SPEC, { run: fakeRun({ stdout: line(LIMIT), cancelled: true }).run, binary: 'claude' });
  const good = await runClaudeStage(SPEC, { run: fakeRun({ stdout: line(RESULT), stderr: 'usage limit reached' }).run, binary: 'claude' });
  for (const out of [timedOut, cancelled, good]) assert.equal('errorKind' in out, false);
});
