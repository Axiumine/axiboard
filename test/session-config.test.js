// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const SessionConfig = require(srcPaths.file('public/session-config'));

// The renderer's table of CLIs (ui/utils.ts, built as a classic script: testing/page-helpers.js), which the views read labels and abilities from.

test('quick-launch defaults pick up newly defined settings without another option-copying list', async () => {
  // The launch helpers are TypeScript now (views/dialogs/session-launch.ts) and read the shared registry module itself.
  const shared = require('../shared/src/session-config.ts');
  const field = { key: 'futureOption', label: 'Future option', type: 'text', default: '' };
  shared.FIELDS.claude.push(field);
  const hadWindow = Object.hasOwn(globalThis, 'window');
  const savedWindow = globalThis.window;
  globalThis.window = {
    api: {
      getEffectiveSettings: async () => ({ permissionMode: null, chrome: false, addDirs: '', codexModel: 'model', futureOption: 'future value', hiddenProjects: ['/not-a-launch-option'] }),
    },
  };
  try {
    const { resolveDefaultSessionOptions } = require(srcPaths.file('src/renderer/views/dialogs/session-launch.ts'));
    const options = await resolveDefaultSessionOptions({ projectPath: '/project' });
    assert.equal(options.futureOption, 'future value');
    assert.equal(options.permissionMode, null);
    assert.equal(options.chrome, false);
    assert.equal(options.addDirs, '');
    assert.equal(options.codexModel, 'model');
    assert.equal(options.hiddenProjects, undefined);
  } finally {
    shared.FIELDS.claude.pop();
    if (hadWindow) globalThis.window = savedWindow;
    else delete globalThis.window;
  }
});

test('custom false, null and empty values beat folder defaults; untouched fields follow changes', () => {
  const overrides = { permissionMode: null, dangerouslySkipPermissions: false, chrome: false, addDirs: '' };
  const defaults = { permissionMode: 'bypassPermissions', dangerouslySkipPermissions: true, chrome: true, addDirs: '/inherited', preLaunchCmd: 'old-prefix', codexModel: 'unrelated' };
  const options = SessionConfig.resolveOptions('claude', defaults, overrides);
  for (const [key, value] of Object.entries(overrides)) assert.equal(options[key], value);
  assert.equal(options.preLaunchCmd, 'old-prefix');
  assert.equal(options.codexModel, undefined);
  assert.equal(SessionConfig.resolveOptions('claude', { ...defaults, preLaunchCmd: 'new-prefix' }, overrides).preLaunchCmd, 'new-prefix');
  assert.equal(SessionConfig.resolveOptions('claude', defaults, {}).chrome, true, 'reset to inheritance');
});

test('configuration rejects cross-CLI fields, internal launch flags and invalid values', () => {
  for (const input of [{ permissionMode: 'plan' }, { worktree: true }, { forkFrom: 'id' }, { scheduleId: 'id' }]) {
    assert.throws(() => SessionConfig.normalizeOverrides('codex', input), /Unsupported/);
  }
  assert.throws(() => SessionConfig.normalizeOverrides('claude', { chrome: 'false' }), /on or off/);
  assert.throws(() => SessionConfig.normalizeOverrides('codex', { codexSandbox: 'unknown' }), /Invalid Sandbox/);
  assert.throws(() => SessionConfig.normalizeOverrides('claude', { preLaunchCmd: 'one\ntwo' }), /single line/);
  assert.throws(() => SessionConfig.normalizeByCli(JSON.parse('{"__proto__":{}}')), /Invalid CLI/);
  assert.deepEqual(SessionConfig.normalizeByCli({ claude: {}, codex: { codexModel: ' model ' } }), { claude: {}, codex: { codexModel: 'model' } });
});

/**
 * launchScheduledSession of src/renderer/views/schedules/schedules-model.ts, over the page's
 * window.api and launchNewSession (read from window when it is called).
 */
function loadScheduleLaunch(api, launchNewSession) {
  globalThis.window = { api, launchNewSession };
  const model = require(srcPaths.file('src/renderer/views/schedules/schedules-model.ts'));
  // R23e: the model imports the app shell's launchNewSession; scheduleCalls is its seam for the page's stand-in.
  model.scheduleCalls.launchNewSession = (...args) => globalThis.window.launchNewSession(...args);
  return model.launchScheduledSession;
}

test('scheduled launches use current folder defaults with only the selected CLI overrides', async () => {
  let defaults = { permissionMode: 'plan', chrome: true, codexSandbox: 'workspace-write', codexModel: 'folder-model' };
  const launches = [];
  const folders = [];
  const launchScheduledSession = loadScheduleLaunch(
    {
      getEffectiveSettings: async (folder) => {
        folders.push(folder);
        return defaults;
      },
    },
    async (target, options, behavior) => {
      launches.push({ target, options, behavior });
    },
  );
  const schedule = {
    id: 'schedule',
    prompt: 'Do it',
    sessionConfig: {
      claude: { permissionMode: null, chrome: false },
      codex: { codexModel: 'custom-model' },
    },
  };
  await launchScheduledSession({ schedule, target: { projectPath: '/first', projectId: 'project', trackId: 'track' }, runtime: 'claude' });
  assert.equal(launches[0].options.permissionMode, null);
  assert.equal(launches[0].options.chrome, false);
  assert.equal(launches[0].options.codexModel, undefined);
  assert.equal(launches[0].options.initialPrompt, 'Do it');
  assert.equal(launches[0].options.scheduleId, 'schedule');
  assert.equal(launches[0].behavior.focus, false);
  defaults = { ...defaults, codexSandbox: 'read-only' };
  await launchScheduledSession({ schedule, target: { projectPath: '/moved' }, runtime: 'codex' });
  assert.equal(launches[1].options.codexSandbox, 'read-only');
  assert.equal(launches[1].options.codexModel, 'custom-model');
  assert.equal(launches[1].options.permissionMode, undefined);
  assert.deepEqual(folders, ['/first', '/moved']);
});

test('optional settings wait behind More options until they hold a value', () => {
  const empty = SessionConfig.resolveOptions('claude', {}, {});
  assert.deepEqual(SessionConfig.fieldsBehindMore('claude', empty), ['model', 'effort', 'allowedTools', 'customArgs', 'appendSystemPrompt', 'preLaunchCmd', 'addDirs']);
  const filled = SessionConfig.resolveOptions('claude', { preLaunchCmd: 'aws-vault exec prod --' }, { model: 'opus' });
  assert.deepEqual(SessionConfig.fieldsBehindMore('claude', filled), ['effort', 'allowedTools', 'customArgs', 'appendSystemPrompt', 'addDirs'], 'a saved model and a folder pre-launch command stay in view');
  assert.deepEqual(SessionConfig.fieldsBehindMore('codex', SessionConfig.resolveOptions('codex', {}, {})), ['codexModel', 'codexEffort', 'preLaunchCmd', 'addDirs']);
  assert.ok(!SessionConfig.fieldsBehindMore('claude', empty).includes('permissionMode'), 'the main settings are never tucked away');
});

test('model and effort are per-CLI settings that default to unset', () => {
  const claude = SessionConfig.resolveOptions('claude', {}, {});
  assert.equal(claude.model, '');
  assert.equal(claude.effort, '');
  assert.equal(SessionConfig.resolveOptions('codex', {}, {}).codexEffort, '');
  assert.deepEqual(SessionConfig.normalizeOverrides('claude', { model: ' opus ', effort: 'max' }), { model: 'opus', effort: 'max' });
  assert.throws(() => SessionConfig.normalizeOverrides('claude', { effort: 'ultra' }), /Invalid Effort/);
  assert.equal(SessionConfig.normalizeOverrides('codex', { codexEffort: 'ultra' }).codexEffort, 'ultra');
  assert.throws(() => SessionConfig.normalizeOverrides('codex', { effort: 'high' }), /Unsupported/);
  assert.throws(() => SessionConfig.normalizeOverrides('claude', { codexEffort: 'high' }), /Unsupported/);
});

test("a schedule's model and effort reach the argv of the CLI it runs on", async () => {
  const launches = [];
  const launchScheduledSession = loadScheduleLaunch(
    {
      getEffectiveSettings: async () => ({ model: 'folder-model', effort: 'low', codexModel: '', codexEffort: 'low' }),
    },
    async (target, options) => {
      launches.push(options);
    },
  );
  const schedule = {
    id: 'schedule',
    prompt: 'Do it',
    sessionConfig: {
      claude: { model: 'opus', effort: 'high' },
      codex: { codexModel: 'gpt-5.5', codexEffort: 'xhigh' },
    },
  };
  await launchScheduledSession({ schedule, target: { projectPath: '/p' }, runtime: 'claude' });
  await launchScheduledSession({ schedule, target: { projectPath: '/p' }, runtime: 'codex' });
  const claudeArgs = require(srcPaths.file('harnesses/claude')).buildLaunchArgs({ sessionId: 's', isNew: true, options: launches[0] });
  assert.equal(claudeArgs[claudeArgs.indexOf('--model') + 1], 'opus');
  assert.equal(claudeArgs[claudeArgs.indexOf('--effort') + 1], 'high');
  const codexArgs = require(srcPaths.file('harnesses/codex')).buildLaunchArgs({ sessionId: 's', isNew: true, options: launches[1] });
  assert.equal(codexArgs[codexArgs.indexOf('--model') + 1], 'gpt-5.5');
  assert.ok(codexArgs.includes('model_reasoning_effort="xhigh"'));
  assert.ok(!codexArgs.includes('--effort'), 'the Claude flag never reaches codex');
  // Nothing set anywhere: no flag, so each CLI keeps its own default.
  await launchScheduledSession({ schedule: { ...schedule, sessionConfig: { claude: { model: '', effort: '' } } }, target: { projectPath: '/p' }, runtime: 'claude' });
  const bare = require(srcPaths.file('harnesses/claude')).buildLaunchArgs({ sessionId: 's', isNew: true, options: launches[2] });
  assert.ok(!bare.includes('--model') && !bare.includes('--effort'));
});

test('the mode that asks is a choice of its own, and no mode at all is what Claude Code starts in', () => {
  const claude = require(srcPaths.file('harnesses/claude'));
  const argsWith = (permissionMode) => claude.buildLaunchArgs({ sessionId: 'a', isNew: true, options: SessionConfig.resolveOptions('claude', { permissionMode }) });
  const manual = argsWith('default');
  assert.equal(manual[manual.indexOf('--permission-mode') + 1], 'default');
  assert.ok(!argsWith(null).includes('--permission-mode'));
  const said = Object.fromEntries(SessionConfig.PERMISSION_MODES.map(({ value, label, desc }) => [value, `${label}: ${desc}`]));
  assert.match(said.default, /^Manual: Asks/);
  assert.match(said.null, /^Claude Code's own setting: /);
  assert.doesNotMatch(said.null, /prompt|ask/i, 'it does not say that Claude asks: recent versions start in Auto');
});

test('additional Claude instructions preserve multiline text through settings and launch', () => {
  const appendSystemPrompt = 'First line.\n  Indented instructions.\n';
  const options = SessionConfig.resolveOptions('claude', {}, { appendSystemPrompt, allowedTools: 'Read,Write' });
  assert.equal(options.appendSystemPrompt, appendSystemPrompt);
  const args = require(srcPaths.file('harnesses/claude')).buildLaunchArgs({ sessionId: 'test', isNew: true, options });
  assert.equal(args[args.indexOf('--append-system-prompt') + 1], appendSystemPrompt);
  assert.equal(args[args.indexOf('--allowedTools') + 1], 'Read,Write');
  assert.throws(() => SessionConfig.normalizeOverrides('claude', { appendSystemPrompt: 'bad\x00prompt' }), /unsafe characters/);
  assert.throws(() => SessionConfig.normalizeOverrides('codex', { allowedTools: 'Read' }), /Unsupported/);
});

test('resume with config shows and passes the settings of the CLI that wrote the session', async () => {
  // The dialog is React now (views/dialogs/dialogs.tsx): drawn in the golden harness's jsdom window.
  const golden = require('../testing/golden/index.js');
  const React = require('react');
  const opened = [];
  const effective = { codexSandbox: 'workspace-write', codexModel: 'gpt-5', permissionMode: 'plan', chrome: true };
  const env = await golden.renderReact(React.createElement('div'), {
    results: { getEffectiveSettings: () => Promise.resolve(effective) },
    globals: { openSession: (session, options) => opened.push([session, options]) },
  });
  // R23e: the dialog resumes through the app shell's openSession chain; its hook gives the stand-in.
  require(srcPaths.file('src/renderer/app/shell/open-session.ts')).wrapOpenSession(() => (session, options) => globalThis.window.openSession(session, options));
  try {
    const { showResumeSessionDialog } = require(srcPaths.file('src/renderer/views/dialogs/dialogs.tsx'));
    const session = { sessionId: 'abc', projectPath: '/project', runtime: 'codex', name: 'Daily check' };
    await env.run(() => {
      void showResumeSessionDialog(session);
    });
    // The form is Codex's, in resume mode: Codex's own fields, none of Claude's.
    const dialog = env.document.querySelector('.new-session-dialog');
    assert.match(dialog.querySelector('h3').textContent, /Resume Codex Session/);
    assert.ok(dialog.querySelector('[data-config-field="codexSandbox"]'));
    assert.ok(!dialog.querySelector('[data-config-field="permissionMode"]'));
    await env.click('.new-session-start-btn');
    assert.equal(opened[0][0], session);
    const options = opened[0][1];
    assert.equal(options.codexSandbox, 'workspace-write');
    assert.equal(options.codexModel, 'gpt-5');
    assert.equal(options.permissionMode, undefined);
    assert.equal(options.chrome, undefined);
    // Resume mode: the settings only a new session reads (a worktree) are not offered.
    await env.run(() => {
      void showResumeSessionDialog({ sessionId: 'def', projectPath: '/project' });
    });
    assert.ok(env.document.querySelector('[data-config-field="permissionMode"]'));
    assert.ok(!env.document.querySelector('[data-config-field="worktree"]'));
    await env.click('.new-session-cancel-btn');
  } finally {
    await env.unmount();
  }
});

test('OpenCode offers auto-approve, its model and effort, and the common launch prefix, not extra directories', () => {
  const keys = SessionConfig.fieldsFor('opencode').map((f) => f.key);
  assert.deepEqual(keys, ['dangerouslySkipPermissions', 'opencodeModel', 'opencodeEffort', 'preLaunchCmd']);
  const auto = SessionConfig.fieldsFor('opencode')[0];
  assert.equal(auto.type, 'boolean');
  assert.ok(!auto.hidden, 'shown in the form');
  // Other CLIs keep the common directories field.
  assert.ok(SessionConfig.fieldsFor('codex').some((f) => f.key === 'addDirs'));
  assert.ok(SessionConfig.fieldsFor('claude').some((f) => f.key === 'addDirs'));
  assert.throws(() => SessionConfig.normalizeOverrides('opencode', { addDirs: '/x' }), /Unsupported/);
  assert.deepEqual(SessionConfig.resolveOptions('opencode', { dangerouslySkipPermissions: true, addDirs: '/x', codexModel: 'm' }, {}), { dangerouslySkipPermissions: true, opencodeModel: '', opencodeEffort: '', preLaunchCmd: '' });
});

test("OpenCode's model and effort are options of its own, blank for OpenCode's default, as text", () => {
  const fields = Object.fromEntries(SessionConfig.fieldsFor('opencode').map((field) => [field.key, field]));
  assert.deepEqual(Object.keys(fields), ['dangerouslySkipPermissions', 'opencodeModel', 'opencodeEffort', 'preLaunchCmd']);
  for (const key of ['opencodeModel', 'opencodeEffort']) {
    assert.equal(fields[key].type, 'text', key);
    assert.equal(fields[key].default, '', key);
    assert.equal(fields[key].more, true, `${key} waits behind More options`);
  }
  assert.deepEqual(SessionConfig.resolveOptions('opencode', {}, {}), { dangerouslySkipPermissions: false, opencodeModel: '', opencodeEffort: '', preLaunchCmd: '' });
  assert.deepEqual(SessionConfig.normalizeOverrides('opencode', { opencodeModel: ' openrouter/meta/llama-3 ', opencodeEffort: 'high' }), { opencodeModel: 'openrouter/meta/llama-3', opencodeEffort: 'high' });
  assert.throws(() => SessionConfig.normalizeOverrides('opencode', { opencodeModel: 'p/m\nx' }), /single line/);
  // Claude's and Codex's model fields are not OpenCode's.
  assert.throws(() => SessionConfig.normalizeOverrides('opencode', { model: 'opus' }), /Unsupported/);
  assert.throws(() => SessionConfig.normalizeOverrides('claude', { opencodeModel: 'p/m' }), /Unsupported/);
});
