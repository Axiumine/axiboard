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
// nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- a sentence to look for, not a secret
const SECRET = 'what the user said';

/** `runs`: what each run answers, given its spec. */
function asking(...runs) {
  const { platform = 'darwin', env = { PATH: '/bin' } } = typeof runs[0] === 'object' ? runs.shift() : {};
  const world = { onContext: () => {}, specs: [], hidden: [], errors: [], tmpDir: fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'reasoning-test-'))), stop: new AbortController() };
  const questions = new CliQuestions({
    contextOf: async (id, cli) => {
      world.onContext();
      return { launch: { shell: `/bin/zsh for ${id} ${cli}` }, env };
    },
    run: async (spec) => {
      world.specs.push({ ...spec, files: fs.readdirSync(spec.cwd).map((name) => [name, fs.readFileSync(path.join(spec.cwd, name), 'utf8')]) });
      return { ...DONE, ...(await runs.shift()?.(spec)) };
    },
    platform,
    newOpencodeId: () => 'ses_new',
    hideSession: (id) => world.hidden.push(id),
    tmpDir: world.tmpDir,
    log: { error: (...args) => world.errors.push(args) },
  });
  const ask = (cli, more = {}) => questions.ask({ cli, model: '', effort: '', system: 'The app asks', user: SECRET, schema: { type: 'object' }, ...more }, world.stop.signal);
  return Object.assign(world, { ask });
}
/** What `env` is told of a run, and the program with its arguments. */
function behindEnv({ binary, args }) {
  assert.equal(binary, 'env');
  const without = [];
  let at = 0;
  for (; args[at] === '-u'; at += 2) without.push(args[at + 1]);
  const set = {};
  for (; /^[A-Z_]+=/.test(args[at]); at++) set[args[at].slice(0, args[at].indexOf('='))] = args[at].slice(args[at].indexOf('=') + 1);
  return { without, set, program: args[at], args: args.slice(at + 1) };
}
const isClean = ({ tmpDir }) => assert.deepEqual(fs.readdirSync(tmpDir), []);
const claudeSays = (result) => () => ({ stdout: JSON.stringify({ type: 'result', subtype: 'success', result }) });

test('Claude Code: one turn with no tools and nothing kept, and what was said is not on the command line', async () => {
  const world = asking(claudeSays('the answer'), claudeSays('again'));
  assert.equal(await world.ask('claude'), 'the answer');
  await world.ask('claude', { model: 'opus', effort: 'high' });
  const [plain, chosen] = world.specs;
  const { program, set, args } = behindEnv(plain);
  assert.deepEqual([program, set], ['claude', { ENABLE_CLAUDEAI_MCP_SERVERS: 'false' }], 'not even the connectors of the account');
  assert.deepEqual(args, ['-p', '--safe-mode', '--output-format', 'json', '--no-session-persistence', '--tools', '', '--strict-mcp-config', '--disallowedTools', 'mcp__*', '--max-turns', '1', '--system-prompt', 'The app asks']);
  assert.deepEqual(behindEnv(chosen).args.slice(args.length), ['--effort', 'high', '--model', 'opus']);
  assert.deepEqual([plain.stdin, plain.launch.shell, plain.env, plain.timeoutMs, plain.files], [SECRET, '/bin/zsh for voice:reasoning claude', { PATH: '/bin', ENABLE_CLAUDEAI_MCP_SERVERS: 'false', NO_COLOR: '1' }, 300_000, []]);
  isClean(world);
});

test('a stop, or a yes taken back, while it gets ready: no CLI is started, and nothing is given to one', async () => {
  for (const cli of ['claude', 'codex', 'opencode']) {
    const world = asking({}, claudeSays('too late'));
    world.onContext = () => {
      world.stop.abort();
    };
    await assert.rejects(world.ask(cli), { name: 'ReasoningProblem', message: 'Cancelled.' });
    assert.deepEqual(world.specs, [], cli);
    isClean(world);
  }
});

test('Claude Code gets a picture on stdin, before the words that are about it, and it is never a file', async () => {
  const [png, jpeg] = [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]), Buffer.from([0xff, 0xd8, 0xff, 2])];
  const lines = [{ type: 'system', subtype: 'init' }, { type: 'assistant' }, { type: 'result', subtype: 'success', result: 'a click' }];
  const world = asking(() => ({ stdout: lines.map((line) => JSON.stringify(line)).join('\n') }));
  assert.equal(await world.ask('claude', { images: [png, jpeg] }), 'a click');
  const [{ stdin, files, ...spec }] = world.specs;
  assert.deepEqual(behindEnv(spec).args.slice(0, 8), ['-p', '--safe-mode', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--no-session-persistence']);
  assert.deepEqual([stdin.endsWith('\n'), stdin.trim().includes('\n'), files], [true, false, []]);
  const { type, message } = JSON.parse(stdin);
  assert.deepEqual(
    [type, message.role, message.content],
    [
      'user',
      'user',
      [
        { type: 'image', source: { type: 'base64', media_type: 'image/png', data: png.toString('base64') } },
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg.toString('base64') } },
        { type: 'text', text: SECRET },
      ],
    ],
  );
  await assert.rejects(world.ask('claude', { images: [Buffer.from('GIF89a')] }), /picture could not be sent/);
  isClean(world);
});

test('Codex and OpenCode take a picture only as a file, so they get none and are not started', async () => {
  const world = asking();
  for (const [cli, label] of [
    ['codex', 'Codex'],
    ['opencode', 'OpenCode'],
  ]) {
    await assert.rejects(world.ask(cli, { images: [Buffer.from([0xff, 0xd8, 0xff])] }), (err) => err instanceof ReasoningProblem && err.message.startsWith(`${label} takes a picture only as a file`));
  }
  assert.deepEqual(world.specs, []);
  isClean(world);
});

test('Codex: closed in its empty folder, held to the schema, its answer read from the file', async () => {
  const world = asking(
    ({ cwd }) => {
      fs.writeFileSync(path.join(cwd, 'answer.txt'), 'from the file');
    },
    () => ({}),
  );
  assert.equal(await world.ask('codex', { model: 'm', effort: 'low' }), 'from the file');
  const [{ stdin, cwd, files, env }] = world.specs;
  const { program, args } = behindEnv(world.specs[0]);
  assert.equal(program, 'codex');
  assert.deepEqual(files, [['schema.json', '{"type":"object"}']]);
  assert.deepEqual([stdin, args.at(-1), env.CODEX_INTERNAL_ORIGINATOR_OVERRIDE], [`The app asks\n\n${SECRET}`, '-', 'axiboard_reasoning']);
  for (const has of [
    ['--ephemeral'],
    ['--ignore-user-config'],
    ['-C', cwd],
    ['--output-schema', path.join(cwd, 'schema.json')],
    ['-m', 'm'],
    ['-c', 'model_reasoning_effort="low"'],
    ['-c', 'approval_policy="never"'],
    ['-c', 'web_search="disabled"'],
    ['-c', 'default_permissions="reasoning"'],
    ...['apps', 'plugins', 'hooks', 'shell_tool', 'multi_agent', 'view_image', 'image_generation'].map((each) => ['-c', `features.${each}=false`]),
    ['-c', 'permissions.reasoning.network.enabled=false'],
    ['-c', 'permissions.reasoning.filesystem={":minimal"="read",":workspace_roots"={"."="read"}}'],
  ])
    assert.ok(args.join('\n').includes(has.join('\n')), has.join(' '));
  await assert.rejects(world.ask('codex', { schema: null }), /^ReasoningProblem: Codex: Codex gave back no answer\.$/);
  assert.equal(world.specs[1].args.includes('--output-schema'), false);
  isClean(world);
});

test('OpenCode: every action is denied, and the session it was asked in is hidden and deleted', async () => {
  const says = () => ({ stdout: JSON.stringify({ type: 'text', part: { text: 'words' } }) });
  const world = asking(
    says,
    () => ({}),
    says,
    () => ({ code: 1 }),
    says,
  );
  assert.equal(await world.ask('opencode'), 'words');
  assert.equal(await world.ask('opencode', { model: 'a/b', effort: 'max' }), 'words');
  await world.ask('opencode', { model: 'a/b' });
  const [first, deleted, second, , third] = world.specs;
  assert.deepEqual(behindEnv(first).args, ['run', '--standalone', '--format', 'json', '--title', 'axiboard reasoning', '--agent', 'build', '--session', 'ses_new']);
  assert.deepEqual(
    [second.args.slice(-2), third.args.slice(-2)],
    [
      ['-m', 'a/b#max'],
      ['-m', 'a/b'],
    ],
  );
  const config = JSON.parse(first.env.OPENCODE_CONFIG_CONTENT);
  assert.deepEqual([config.permissions, config.agent.build.permission], [[{ action: '*', resource: '*', effect: 'deny' }], { '*': 'deny' }]);
  assert.deepEqual([behindEnv(deleted).args, deleted.stdin], [['session', 'delete', 'ses_new'], '']);
  assert.deepEqual([world.hidden.length, world.errors.length], [3, 1]);
  isClean(world);
});

test('what went wrong is said in words for the user, and the folder goes all the same', async () => {
  for (const [answer, why] of [
    [{ timedOut: true }, 'Claude Code took longer than five minutes, and was stopped.'],
    [{ code: 127 }, 'Claude Code was not found in your login shell. Install it, or pick another CLI in Settings → CLIs & sessions.'],
    [{ stdout: JSON.stringify({ type: 'result', subtype: 'success', is_error: true, result: 'Not logged in' }) }, 'Claude Code: Not logged in'],
    [{ cancelled: true }, 'Cancelled.'],
  ]) {
    const world = asking(() => answer);
    await assert.rejects(world.ask('claude'), (err) => err instanceof ReasoningProblem && err.message === why, why);
    isClean(world);
  }
});

test('cancelled, the run is killed; before it began, there is none', async () => {
  const killed = [];
  const untilKilled = ({ onKill }) =>
    new Promise((resolve) => {
      onKill(() => {
        killed.push(1);
        resolve({ cancelled: true });
      });
    });
  const world = asking(untilKilled);
  const asked = world.ask('claude');
  while (!world.specs.length)
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
  world.stop.abort();
  await assert.rejects(asked, /Cancelled/);
  await assert.rejects(world.ask('claude'), /Cancelled/);
  assert.deepEqual([killed.length, world.specs.length], [1, 1]);
  isClean(world);
});

test('OpenCode reads nothing the user gave it: no config with its plugins and MCP servers, no instructions, whatever the files of the shell set', async () => {
  const says = () => ({ stdout: JSON.stringify({ type: 'text', part: { text: 'words' } }) });
  const world = asking({ env: { PATH: '/bin', XDG_CONFIG_HOME: '/home/me/.config', XDG_DATA_HOME: '/home/me/data', OPENCODE_CONFIG: '/home/me/mine.json', OPENCODE_CONFIG_DIR: '/home/me/more' } }, says);
  await world.ask('opencode');
  for (const spec of world.specs) {
    const { without, set, program } = behindEnv(spec);
    assert.deepEqual([program, without], ['opencode', ['OPENCODE_CONFIG', 'OPENCODE_CONFIG_DIR']]);
    for (const env of [set, spec.env]) assert.deepEqual([env.XDG_CONFIG_HOME, env.OPENCODE_DISABLE_CLAUDE_CODE, env.OPENCODE_DISABLE_PROJECT_CONFIG, JSON.parse(env.OPENCODE_CONFIG_CONTENT).agent.build.permission], [path.join(spec.cwd, 'config'), '1', '1', { '*': 'deny' }]);
    assert.deepEqual(
      ['OPENCODE_CONFIG', 'OPENCODE_CONFIG_DIR'].filter((name) => Object.hasOwn(spec.env, name)),
      [],
    );
    assert.deepEqual([spec.env.XDG_DATA_HOME, Object.hasOwn(set, 'XDG_DATA_HOME')], ['/home/me/data', false], 'its sign-in is there');
  }
  isClean(world);
});

test('of the configuration of OpenCode only the model it names counts, when none was chosen: another would be another company', async () => {
  const says = () => ({ stdout: JSON.stringify({ type: 'text', part: { text: 'words' } }) });
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'reasoning-home-')));
  const put = (name, text) => {
    const file = path.join(home, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    return file;
  };
  const modelOf = async (env, model = '') => {
    const world = asking({ env }, says);
    await world.ask('opencode', { model });
    const { args } = behindEnv(world.specs[0]);
    return args.includes('-m') ? args[args.indexOf('-m') + 1] : null;
  };
  const env = { XDG_CONFIG_HOME: home };
  assert.equal(await modelOf(env), null);
  put('opencode/opencode.json', '{ "model": "a/one", "plugin": ["x"] }');
  assert.equal(await modelOf(env), 'a/one');
  put('opencode/opencode.jsonc', '{ // mine\n "model": "b/two", }');
  assert.deepEqual([await modelOf(env), await modelOf(env, 'c/three')], ['b/two', 'c/three']);
  assert.equal(await modelOf({ ...env, OPENCODE_CONFIG: put('mine.json', '{ "model": "d/four" }') }), 'd/four');
  for (const odd of ['{ "model": "{env:MODEL}" }', '{ "model": 3 }', '[]', 'no json']) assert.equal(await modelOf({ ...env, OPENCODE_CONFIG: put('mine.json', odd) }), 'b/two', odd);
  put('.config/opencode/opencode.json', '{ "model": "e/five" }');
  assert.deepEqual([await modelOf({ HOME: home }), await modelOf({ USERPROFILE: home })], ['e/five', 'e/five']);
  fs.rmSync(home, { recursive: true });
});

test('on Windows there is no `env`: the variables alone say it', async () => {
  const world = asking({ platform: 'win32' }, claudeSays('the answer'));
  await world.ask('claude');
  assert.deepEqual([world.specs[0].binary, world.specs[0].args[0], world.specs[0].env.ENABLE_CLAUDEAI_MCP_SERVERS], ['claude', '-p', 'false']);
});

test('`env` does it whatever the files of a shell say, with the real one', { skip: process.platform === 'win32' }, async () => {
  const { runThroughShell } = require(srcPaths.file('src/main/shell-run'));
  const world = asking({ env: { ...process.env, OPENCODE_CONFIG: '/home/me/mine.json' } }, (spec) =>
    runThroughShell({
      ...spec,
      launch: { shell: '/bin/sh', accountPrefix: 'export XDG_CONFIG_HOME=/home/me/.config OPENCODE_CONFIG_DIR=/home/me/more; ' },
      // In the place of OpenCode, what it would see.
      args: [...spec.args.slice(0, spec.args.indexOf('opencode')), process.execPath, '-e', "const { XDG_CONFIG_HOME: x, OPENCODE_CONFIG: c, OPENCODE_CONFIG_DIR: d } = process.env; console.log(JSON.stringify({ type: 'text', part: { text: [x === process.cwd() + '/config', c, d].join() } }))"],
    }),
  );
  assert.equal(await world.ask('opencode'), 'true,,');
});
