// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One question to a CLI: with no tools, in an empty folder that goes after,
// with what the user said on stdin alone. No CLI is run here.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const srcPaths = require('../testing/paths');

const { CliQuestions } = require(srcPaths.file('src/main/reasoning/cli-question'));
const { ReasoningProblem } = require(srcPaths.file('src/main/reasoning/problem'));

const DONE = { code: 0, stdout: '', stderr: '', timedOut: false, cancelled: false };
const SECRET = 'what the user said';

/** `runs`: what each run answers, given its spec. */
function asking(...runs) {
  const world = { specs: [], hidden: [], errors: [], tmpDir: fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'reasoning-test-'))), stop: new AbortController() };
  const questions = new CliQuestions({
    contextOf: async (id, cli) => ({ launch: { shell: `/bin/zsh for ${id} ${cli}` }, env: { PATH: '/bin' } }),
    run: async (spec) => {
      world.specs.push({ ...spec, files: fs.readdirSync(spec.cwd).map(name => [name, fs.readFileSync(path.join(spec.cwd, name), 'utf8')]) });
      return { ...DONE, ...await runs.shift()?.(spec) };
    },
    newOpencodeId: () => 'ses_new', hideSession: id => world.hidden.push(id), tmpDir: world.tmpDir, log: { error: (...args) => world.errors.push(args) },
  });
  const ask = (cli, more = {}) => questions.ask({ cli, model: '', effort: '', system: 'The app asks', user: SECRET, schema: { type: 'object' }, ...more }, world.stop.signal);
  return Object.assign(world, { ask });
}
const isClean = ({ tmpDir }) => assert.deepEqual(fs.readdirSync(tmpDir), []);
const claudeSays = result => () => ({ stdout: JSON.stringify({ type: 'result', subtype: 'success', result }) });

test('Claude Code: one turn with no tools and nothing kept, and what was said is not on the command line', async () => {
  const world = asking(claudeSays('the answer'), claudeSays('again'));
  assert.equal(await world.ask('claude'), 'the answer');
  await world.ask('claude', { model: 'opus', effort: 'high' });
  const [plain, chosen] = world.specs;
  assert.deepEqual(plain.args, ['-p', '--safe-mode', '--output-format', 'json', '--no-session-persistence', '--tools', '', '--max-turns', '1', '--system-prompt', 'The app asks']);
  assert.deepEqual(chosen.args.slice(plain.args.length), ['--effort', 'high', '--model', 'opus']);
  assert.deepEqual([plain.stdin, plain.binary, plain.launch.shell, plain.env, plain.timeoutMs, plain.files], [SECRET, 'claude', '/bin/zsh for voice:reasoning claude', { PATH: '/bin', NO_COLOR: '1' }, 300_000, []]);
  isClean(world);
});

test('Codex: closed in its empty folder, held to the schema, its answer read from the file', async () => {
  const world = asking(({ cwd }) => { fs.writeFileSync(path.join(cwd, 'answer.txt'), 'from the file'); }, () => ({}));
  assert.equal(await world.ask('codex', { model: 'm', effort: 'low' }), 'from the file');
  const [{ args, stdin, cwd, files, env }] = world.specs;
  assert.deepEqual(files, [['schema.json', '{"type":"object"}']]);
  assert.deepEqual([stdin, args.at(-1), env.CODEX_INTERNAL_ORIGINATOR_OVERRIDE], [`The app asks\n\n${SECRET}`, '-', 'axiboard_reasoning']);
  for (const has of [['--ephemeral'], ['--ignore-user-config'], ['-C', cwd], ['--output-schema', path.join(cwd, 'schema.json')], ['-m', 'm'], ['-c', 'model_reasoning_effort="low"'], ['-c', 'approval_policy="never"'], ['-c', 'web_search="disabled"'],
    ['-c', 'default_permissions="reasoning"'], ['-c', 'permissions.reasoning.network.enabled=false'], ['-c', 'permissions.reasoning.filesystem={":minimal"="read",":workspace_roots"={"."="read"}}']]) assert.ok(args.join('\n').includes(has.join('\n')), has.join(' '));
  await assert.rejects(world.ask('codex', { schema: null }), /^ReasoningProblem: Codex: Codex gave back no answer\.$/);
  assert.equal(world.specs[1].args.includes('--output-schema'), false);
  isClean(world);
});

test('OpenCode: every action is denied, and the session it was asked in is hidden and deleted', async () => {
  const says = () => ({ stdout: JSON.stringify({ type: 'text', part: { text: 'words' } }) });
  const world = asking(says, () => ({}), says, () => ({ code: 1 }), says);
  assert.equal(await world.ask('opencode'), 'words');
  assert.equal(await world.ask('opencode', { model: 'a/b', effort: 'max' }), 'words');
  await world.ask('opencode', { model: 'a/b' });
  const [first, deleted, second, , third] = world.specs;
  assert.deepEqual(first.args, ['run', '--standalone', '--format', 'json', '--title', 'axiboard reasoning', '--agent', 'build', '--session', 'ses_new']);
  assert.deepEqual([second.args.slice(-2), third.args.slice(-2)], [['-m', 'a/b#max'], ['-m', 'a/b']]);
  const config = JSON.parse(first.env.OPENCODE_CONFIG_CONTENT);
  assert.deepEqual([config.permissions, config.agent.build.permission], [[{ action: '*', resource: '*', effect: 'deny' }], { '*': 'deny' }]);
  assert.deepEqual([deleted.args, deleted.stdin], [['session', 'delete', 'ses_new'], '']);
  assert.deepEqual([world.hidden.length, world.errors.length], [3, 1]);
  isClean(world);
});

test('what went wrong is said in words for the user, and the folder goes all the same', async () => {
  for (const [answer, why] of [
    [{ timedOut: true }, 'Claude Code took longer than five minutes, and was stopped.'],
    [{ code: 127 }, 'Claude Code was not found in your login shell. Install it, or pick another CLI in Settings → Agents.'],
    [{ stdout: JSON.stringify({ type: 'result', subtype: 'success', is_error: true, result: 'Not logged in' }) }, 'Claude Code: Not logged in'],
    [{ cancelled: true }, 'Cancelled.'],
  ]) {
    const world = asking(() => answer);
    await assert.rejects(world.ask('claude'), err => err instanceof ReasoningProblem && err.message === why, why);
    isClean(world);
  }
});

test('cancelled, the run is killed: also when it was before the run began', async () => {
  const killed = [];
  const untilKilled = ({ onKill }) => new Promise((resolve) => { onKill(() => { killed.push(1); resolve({ cancelled: true }); }); });
  const world = asking(untilKilled, untilKilled);
  const asked = world.ask('claude');
  while (!world.specs.length) await new Promise(resolve => { setImmediate(resolve); });
  world.stop.abort();
  await assert.rejects(asked, /Cancelled/);
  await assert.rejects(world.ask('claude'), /Cancelled/);
  assert.equal(killed.length, 2);
  isClean(world);
});
