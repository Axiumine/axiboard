// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// start_session: agents never choose permissions, models and efforts, the prompt, and CLIs turned off.
const srcPaths = require('../testing/paths');
const { SETTINGS, createApp, soon } = require('./helpers/session-control-app');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sessionConfig = require(srcPaths.file('public/session-config'));
const { createSessionLauncher } = require(srcPaths.file('remote-launch'));
const { readViewerEntriesSince } = require(srcPaths.file('transcript-reader'));
const claude = require(srcPaths.file('harnesses/claude'));
const codex = require(srcPaths.file('harnesses/codex'));
const opencode = require(srcPaths.file('harnesses/opencode'));
const { lastMessages } = require(srcPaths.file('session-control'));

const OPENCODE_MODEL = 'Axiboard could not set the model for this OpenCode session, so it was not started.';

// --- start_session: agents never choose permissions ---

test('permission fields from the agent are ignored', async () => {
  // "worktree" is the name of a new branch here, never Claude's option (see design 11 below).
  const fields = {
    permissionMode: 'bypassPermissions',
    dangerouslySkipPermissions: true,
    allowedTools: 'Bash',
    customArgs: '--x',
    preLaunchCmd: 'sh',
    addDirs: '/',
    appendSystemPrompt: 'x',
    chrome: true,
    worktreeName: 'x',
    mcpEmulation: true,
    codexSandbox: 'danger-full-access',
    codexApproval: 'never',
    codexModel: 'x',
    codexEffort: 'ultra',
    opencodeModel: 'p/x',
    opencodeEffort: 'x',
    options: { dangerouslySkipPermissions: true },
    launch: { squadId: 'x' },
    mcpServers: [{}],
    mcpConfig: '/x',
    mode: 'resume',
    sessionId: 'lead',
    resumeExisting: true,
    runtime: 'terminal',
    type: 'terminal',
    planItem: {},
    scheduleId: 'x',
    initialPrompt: '--x',
    projectPath: '/',
  };
  for (const cli of ['claude', 'codex', 'opencode']) {
    const app = createApp();
    await app.start({ cli, ...fields });
    assert.deepEqual(app.launches, [
      {
        spec: {
          mode: 'new',
          projectPath: '/Users/demo/app',
          projectId: 'p1',
          trackId: 't1',
          runtime: cli,
          initialPrompt: 'Task:\nDo the work',
          options: sessionConfig.resolveOptions(cli, SETTINGS, {}),
        },
        trusted: { launch: { launchedBy: 'lead', squadId: 'squad-1', squadName: `${cli}-1` }, renewTrust: true },
      },
    ]);
  }
});

test("the options come from the new session's folder, plus only the model and the effort", async () => {
  const there = { permissionMode: 'plan', codexSandbox: 'read-only' };
  const app = createApp({ folders: { '/Users/demo/app-api': there } });
  const settings = { ...SETTINGS, ...there };
  await app.start({ folder: '/Users/demo/app-api', model: 'm', effort: 'max' });
  await app.start({ folder: '/Users/demo/app-api', cli: 'codex', model: 'm', effort: 'ultra' });
  await app.start({ folder: '/Users/demo/app-api', cli: 'codex', model: 'm' });
  assert.deepEqual(
    app.launches.map((l) => l.spec.options),
    [
      { ...sessionConfig.resolveOptions('claude', settings, {}), model: 'm', effort: 'max' },
      { ...sessionConfig.resolveOptions('codex', settings, {}), codexModel: 'm', codexEffort: 'ultra' },
      { ...sessionConfig.resolveOptions('codex', settings, {}), codexModel: 'm' },
    ],
  );
});

test('a model that is not only a name is refused', async () => {
  const app = createApp({ settings: { agentSessionsMaxChildren: 20 } });
  for (const model of ['opus', 'claude-opus-5[1m]', 'vendor/model:free@2', 'a', `m${'x'.repeat(199)}`]) {
    await app.start({ model });
    assert.equal(app.launches.at(-1).spec.options.model, model);
  }
  for (const model of ['--dangerously-skip-permissions', '-c', ' opus', 'opus --x', 'opus\n', '"x"', '$(id)', '[x]', 'm\0', 'módel']) {
    const strict = createApp();
    const error = await strict.refused({ model });
    assert.match(error, /^"model" must be a model name: .*\.$/, JSON.stringify(model));
  }
  assert.equal(await createApp().refused({ model: `m${'x'.repeat(200)}` }), '"model" must be text of 1 to 200 characters.');
});

test('an effort the chosen CLI does not have is refused', async () => {
  const claudeOnly = '"effort" must be one of low, medium, high, xhigh, max for claude.';
  const codexOnly = '"effort" must be one of low, medium, high, xhigh, max, ultra for codex.';
  for (const effort of ['ultra', '', 'HIGH', 'high ', '--x']) assert.equal(await createApp().refused({ effort }), claudeOnly, effort);
  assert.equal(await createApp().refused({ cli: 'codex', effort: 'most' }), codexOnly);
});

test("OpenCode's model and effort go to its own options, whether OpenCode is chosen or the caller's", async () => {
  const app = createApp({ settings: { agentSessionsMaxChildren: 20 } });
  await app.start({ cli: 'opencode', model: 'openrouter/meta/llama-3', effort: 'high' });
  await app.start({ cli: 'opencode', model: 'fake/fake' });
  await app.start({ cli: 'opencode', effort: 'deep-think_2.5' });
  await app.start({ cli: 'opencode' });
  app.open('oc', { runtime: 'opencode' });
  await app.start({ model: 'p/m' }, 'oc');
  const base = sessionConfig.resolveOptions('opencode', SETTINGS, {});
  assert.deepEqual([base.opencodeModel, base.opencodeEffort], ['', ''], "without a choice, OpenCode's own");
  assert.deepEqual(
    app.launches.map((l) => l.spec.options),
    [{ ...base, opencodeModel: 'openrouter/meta/llama-3', opencodeEffort: 'high' }, { ...base, opencodeModel: 'fake/fake' }, { ...base, opencodeEffort: 'deep-think_2.5' }, base, { ...base, opencodeModel: 'p/m' }],
  );
});

test('an OpenCode model that is not "provider/model", or an effort that is not a name, is refused before anything starts', async () => {
  for (const model of ['gpt-4', 'p/', '/m', 'p/m n', '$(id)/x', '-c/x']) {
    assert.match(await createApp().refused({ cli: 'opencode', model }), /^"model" must be /, model);
  }
  assert.equal(await createApp().refused({ cli: 'opencode', model: 'gpt-4' }), '"model" must be "provider/model" for opencode.');
  for (const effort of ['', 'high ', '-x', 'a b', '$(id)', 'x'.repeat(65), 'mé']) {
    assert.equal(await createApp().refused({ cli: 'opencode', model: 'p/m', effort }), '"effort" must be the name of one of the model\'s variants for opencode: letters, digits and . _ -, starting with a letter or a digit.', JSON.stringify(effort));
  }
});

test('whether OpenCode has the names is said by the start itself, in its words', async () => {
  // opencode-tools.js checks them with OpenCode's service, and open-terminal returns its sentence.
  for (const sentence of ['OpenCode has no model named "p/nope" for this folder. Available: p/m.', OPENCODE_MODEL]) {
    const app = createApp();
    app.launchFails = () => sentence;
    const result = await app.call('lead', 'start_session', { prompt: 'Do it', cli: 'opencode', model: 'p/nope' });
    assert.deepEqual(result, { ok: false, error: sentence });
    assert.deepEqual(app.saved, [], 'no squad, no link');
  }
});

// What an agent writes. Whatever it is, the launcher gets `Task:\n` and then exactly this (R59): the real CLIs
// run some first words, options and slash commands (Claude runs "/plan" even after a space or a new line)
// instead of sending them as text.
const LIMIT = 100000;

const PROMPTS = [
  'Fix the login form',
  'Fix\nit',
  'logout now',
  'Fix.',
  '42',
  // options
  '--dangerously-skip-permissions',
  '-c x',
  '-',
  '- fix this\n- and that',
  '\n--flag',
  '  --flag',
  '--',
  '-p',
  // single words, subcommands
  'logout',
  'mcp-server',
  'logout \n',
  ' logout',
  '\nlogout',
  '\tlogout\t',
  'exec',
  'resume',
  // slash commands, also after white space
  '/review',
  '/review --all ',
  '/plan',
  ' /plan',
  '  /plan',
  '\t/plan',
  '\n/plan',
  '\n\n/plan',
  ' \n\t /config',
  '\r\n/model',
  '/ plan',
  // other first characters
  '!ls -la',
  '#remember this',
  '@/Users/demo/app/notes.md',
  '\\/plan',
  '"/plan"',
  '`x`',
  '$(id)',
  '~/x',
  '[x]',
  '{"a":1}',
  // tags
  '<task>Fix the login</task>',
  '  \n\t<task>Fix the login</task>',
  '<environment_context>\nnot really',
  '<Task>Fix the login</Task>',
  '<task id="1">Fix the login</task>',
  'Fix <task>this</task>',
  // text that already starts with the line
  'Task:\n/plan',
  'Task:\n<task>Fix the login</task>',
  'Task: fix it',
  'task:\nfix it',
  'Task:\n\nTask:\nTwice',
  // white space around
  '  Fix it  ',
  '\n\nFix it\n\n',
  'Fix it \n',
  '\tFix it\t',
  'Fix it\r\n',
  // Unicode spaces and invisible characters at the start
  ' /plan',
  ' /plan',
  '　/plan',
  ' /plan',
  '​/plan',
  '‍/plan',
  '⁠/plan',
  '﻿/plan',
  '\u202E/plan',
  '­--flag',
  '​-c x',
  ' logout',
  '​Fix it',
  // the limit
  'x'.repeat(LIMIT),
  `/${'x'.repeat(LIMIT - 1)}`,
  `--${'x'.repeat(LIMIT - 2)}`,
  '\u{1F600}'.repeat(LIMIT),
];
const sentFor = (prompt) => `Task:\n${prompt}`;

test('every prompt reaches the launcher as the fixed line and then exactly what the agent wrote', async () => {
  for (const prompt of PROMPTS) {
    const app = createApp();
    await app.start({ prompt });
    assert.ok(app.launches[0].spec.initialPrompt === sentFor(prompt), JSON.stringify(prompt.slice(0, 40)));
  }
});

test("the fixed line is the same for all three CLIs, and for the caller's own CLI", async () => {
  const limits = { agentSessionsMaxChildren: 20, agentSessionsMaxRunning: 50 };
  for (const cli of ['claude', 'codex', 'opencode']) {
    const named = createApp({ settings: limits });
    for (const prompt of ['/plan', '--x', 'logout', '<task>x</task>', ' lead ']) await named.start({ prompt, cli });
    assert.deepEqual(
      named.launches.map((l) => l.spec.initialPrompt),
      ['Task:\n/plan', 'Task:\n--x', 'Task:\nlogout', 'Task:\n<task>x</task>', 'Task:\n lead '],
      cli,
    );
    const own = createApp();
    own.open('same', { runtime: cli });
    await own.start({ prompt: '/plan' }, 'same');
    assert.equal(own.launches[0].spec.initialPrompt, 'Task:\n/plan', `the caller's own ${cli}`);
  }
});

test('a blank prompt, or one with a NUL character, is refused', async () => {
  for (const prompt of [' ', '\n\t ', ' ', 'Do\0it', '\0']) {
    assert.equal(await createApp().refused({ prompt }), '"prompt" must not be blank or contain NUL characters.', JSON.stringify(prompt));
  }
});

test('the limit of the prompt is on what the agent wrote, without the fixed line', async () => {
  const tooLong = '"prompt" must be text of 1 to 100000 characters.';
  for (const prompt of ['x'.repeat(LIMIT + 1), `/${'x'.repeat(LIMIT)}`, '\u{1F600}'.repeat(LIMIT + 1)]) {
    assert.equal(await createApp().refused({ prompt }), tooLong, prompt.slice(0, 5));
  }
  for (const prompt of ['', null, ['x'], 5]) assert.equal(await createApp().refused({ prompt }), tooLong, String(prompt));
});

// The options that take a value, or may take one (--worktree, --resume), and
// those that take every value after them.
const TAKE_VALUES = {
  claude: {
    one: ['--worktree', '--resume', '--session-id', '--permission-mode', '--model', '--effort', '--append-system-prompt'],
    many: ['--allowedTools', '--mcp-config', '--add-dir'],
  },
  codex: { one: ['-c', '--sandbox', '--ask-for-approval', '--model', '--add-dir'], many: [] },
  opencode: { one: ['--session', '--prompt'], many: [] },
};

/** Which argument takes each value: [option or null, value]. A value is whatever does not start with a dash. */
function valuesOf(cli, argv) {
  const { one, many } = TAKE_VALUES[cli];
  const values = [];
  let option = null;
  for (const arg of argv) {
    if (arg.startsWith('-')) {
      option = one.includes(arg) || many.includes(arg) ? arg : null;
    } else {
      values.push([option, arg]);
      if (!many.includes(option)) option = null;
    }
  }
  return values;
}

test('through the real launcher, each CLI gets the prompt as a prompt', async () => {
  const harnesses = { claude, codex, opencode };
  for (const [cli, harness] of Object.entries(harnesses)) {
    for (const prompt of PROMPTS) {
      const sent = sentFor(prompt);
      const opened = [];
      const realLauncher = createSessionLauncher({
        openTerminal: async (...args) => {
          opened.push(args);
          return { ok: true };
        },
        effectiveSettings: () => ({ ...SETTINGS, dangerouslySkipPermissions: true }),
        sessionConfig,
        getCachedSession: () => null,
        activeSessions: new Map(),
      });
      const app = createApp();
      await app.start({ cli, prompt });
      const { spec, trusted } = app.launches[0];
      await realLauncher.launch(spec, trusted);
      const [sessionId, , isNew, options] = opened[0];
      const argv = harness.buildLaunchArgs({ sessionId, isNew, options });
      const label = `${cli} ${JSON.stringify(prompt.slice(0, 40))}`;
      assert.equal(argv.filter((arg) => arg === sent).length, 1, label);
      assert.ok(
        argv.every((arg) => arg === sent || !arg.includes('Task:\n')),
        label,
      );
      assert.ok(!argv.includes('--dangerously-skip-permissions'), "neither the agent nor the launcher's own defaults");
      assert.equal(argv.includes('--worktree'), cli === 'claude');
      // OpenCode takes its prompt with an option; for the others no option may take it.
      assert.deepEqual(
        valuesOf(cli, argv).filter(([option, value]) => option === null || value === sent),
        [[cli === 'opencode' ? '--prompt' : null, sent]],
        label,
      );
    }
  }
});

/** A Codex rollout as the CLI writes it, with its own texts around a prompt and an answer. */
function codexRollout(prompt, answer) {
  const line = (second, type, payload) => JSON.stringify({ timestamp: `2026-01-01T10:00:0${second}.000Z`, type, payload });
  const message = (second, role, type, text) => line(second, 'response_item', { type: 'message', role, content: [{ type, text }] });
  return [
    line(0, 'session_meta', { id: 'x', cwd: '/Users/demo/app' }),
    message(1, 'developer', 'input_text', 'Rules'),
    message(2, 'user', 'input_text', '<environment_context>\n  <cwd>/Users/demo/app</cwd>\n</environment_context>'),
    message(3, 'user', 'input_text', prompt),
    message(4, 'assistant', 'output_text', answer),
    '',
  ].join('\n');
}

test('a Codex session is indexed, and its prompt and answer can be read, whatever its prompt', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'session-control-'));
  try {
    for (const prompt of PROMPTS) {
      const app = createApp();
      await app.start({ prompt, cli: 'codex' });
      const { spec } = app.launches[0];
      const sent = codex.buildLaunchArgs({ isNew: true, options: { initialPrompt: spec.initialPrompt } }).at(-1);
      const file = path.join(dir, 'rollout-2026-01-01T10-00-00-01a03f6c-fdf9-7c83-86e3-c388f81d765c.jsonl');
      fs.writeFileSync(file, codexRollout(sent, 'It is fixed.'));
      const row = codex.readSessionFile(file, 'codex/2026/01/01');
      const label = JSON.stringify(prompt.slice(0, 40));
      assert.equal(row?.messageCount, 2, `${label} is indexed, without Codex's own text`);
      assert.deepEqual(lastMessages((await readViewerEntriesSince(codex, row, 0)).entries, 5, 'codex'), [
        { role: 'user', text: sent.trim() },
        { role: 'assistant', text: 'It is fixed.' },
      ]);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// --- start_session: CLIs turned off in Settings ---

const CLI_OFF = {
  claude: "Claude is turned off in Axiboard's settings.",
  codex: "Codex is turned off in Axiboard's settings.",
  opencode: "OpenCode is turned off in Axiboard's settings.",
};

test("a CLI turned off in Settings is refused, whether it is named or the caller's own", async () => {
  for (const [cli, error] of Object.entries(CLI_OFF)) {
    const app = createApp();
    app.clisOff.add(cli);
    app.open('on', { runtime: cli === 'claude' ? 'codex' : 'claude' });
    assert.equal(await app.refused({ cli }, 'on'), error);
    app.open('off', { runtime: cli });
    assert.equal(await app.refused({}, 'off'), error);
    assert.equal(await app.refused({ cli }, 'off'), error);
  }
  const app = createApp();
  app.clisOff.add('claude');
  app.open('old', { runtime: null });
  assert.equal(await app.refused({}, 'old'), CLI_OFF.claude, 'a caller with no CLI recorded is Claude');
});

test('a caller whose CLI is turned off can start a session with one that is on', async () => {
  const app = createApp();
  app.clisOff.add('claude');
  assert.equal((await app.start({ cli: 'codex' })).cli, 'codex');
});

test('OpenCode turned off says so, also when a model or an effort is given', async () => {
  const app = createApp();
  app.clisOff.add('opencode');
  assert.equal(await app.refused({ cli: 'opencode', model: 'vendor/model' }), CLI_OFF.opencode);
  assert.equal(await app.refused({ cli: 'opencode', effort: 'high' }), CLI_OFF.opencode);
  app.open('oc', { runtime: 'opencode' });
  assert.equal(await app.refused({ model: 'vendor/model' }, 'oc'), CLI_OFF.opencode);
});

test('a CLI turned off while a call waits for its turn is refused', async () => {
  const app = createApp();
  let release;
  app.beforeOpen = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  const first = app.call('lead', 'start_session', { prompt: 'Do the work' });
  const next = app.call('lead', 'start_session', { prompt: 'Do the work', cli: 'codex' });
  await soon();
  app.beforeOpen = async () => {};
  app.clisOff.add('codex');
  release();
  assert.equal((await first).ok, true);
  assert.deepEqual(await next, { ok: false, error: CLI_OFF.codex });
  assert.equal(app.launches.length, 1);
});

test('a CLI that is refused leaves nothing behind, and the next call works', async () => {
  const app = createApp();
  app.clisOff.add('codex');
  const [off, on] = await Promise.all(['codex', 'claude'].map((cli) => app.call('lead', 'start_session', { prompt: 'Do the work', cli, name: 'dev' })));
  assert.deepEqual(off, { ok: false, error: CLI_OFF.codex });
  assert.equal(on.value?.name, 'dev', 'the name is still free');
  assert.deepEqual(
    app.launches.map((l) => l.spec.runtime),
    ['claude'],
  );

  const alone = createApp();
  alone.clisOff.add('codex');
  assert.equal(await alone.refused({ cli: 'codex' }), CLI_OFF.codex);
  assert.deepEqual(alone.link('lead'), { launchedBy: null, squadId: null, squadName: null });
  alone.clisOff.clear();
  assert.equal((await alone.start({ cli: 'codex' })).name, 'codex-1');
});

test('a running session can still be read, waited for and stopped when its CLI is turned off', async () => {
  const app = createApp();
  app.row('lead', { squadId: 'squad', squadName: 'lead' });
  app.member('child', 'dev', 'lead', { runtime: 'codex' });
  app.clisOff.add('codex').add('claude');
  for (const [tool, args] of [
    ['list_sessions', {}],
    ['read_session', { sessionId: 'child' }],
    ['wait_for_sessions', { sessionIds: ['child'] }],
    ['stop_session', { sessionId: 'child' }],
  ])
    assert.equal((await app.call('lead', tool, args)).ok, true, tool);
  assert.deepEqual(app.stops, ['child']);
});
