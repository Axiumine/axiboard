// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const sessionConfig = require(srcPaths.file('public/session-config'));
const { createSessionLauncher } = require(srcPaths.file('remote-launch'));
const { postCreatePrefix } = require(srcPaths.file('worktree-setup'));

/** A launcher over a recorded openTerminal and a small session cache. */
function setup({ active = new Map(), openResult = { ok: true }, settings = { mcpEmulation: true }, folder = { permissionMode: 'acceptEdits', model: 'opus', unrelated: 'x', ...settings } } = {}) {
  const opened = [];
  const launched = [];
  const launcher = createSessionLauncher({
    openTerminal: async (...args) => {
      opened.push(args);
      return openResult;
    },
    effectiveSettings: () => folder,
    sessionConfig,
    getCachedSession: (id) =>
      ({
        'claude-1': { sessionId: 'claude-1', projectPath: '/p/app', runtime: 'claude' },
        'codex-1': { sessionId: 'codex-1', projectPath: '/p/api', runtime: 'codex' },
      })[id] || null,
    activeSessions: active,
    onLaunched: (id) => launched.push(id),
  });
  return { launcher, opened, launched };
}

test('a new session gets a fresh id, the folder defaults and its project', async () => {
  const { launcher, opened, launched } = setup();
  const result = await launcher.launch({ mode: 'new', projectPath: '/p/app', projectId: 'proj', trackId: 'track', runtime: 'claude', initialPrompt: 'Fix the login' });
  assert.match(result.sessionId, /^[0-9a-f-]{36}$/);
  const [id, path, isNew, options] = opened[0];
  assert.equal(id, result.sessionId);
  assert.equal(path, '/p/app');
  assert.equal(isNew, true);
  assert.equal(options.runtime, 'claude');
  assert.equal(options.permissionMode, 'acceptEdits');
  assert.equal(options.model, 'opus');
  assert.equal(options.unrelated, undefined, 'only options a CLI reads');
  assert.equal(options.initialPrompt, 'Fix the login');
  assert.deepEqual([options.projectId, options.trackId], ['proj', 'track']);
  assert.equal(options.mcpEmulation, false, 'no IDE diff waiting for nobody');
  assert.equal(options.unattended, true, 'no question about trusting folders waiting on the desktop');
  assert.deepEqual(launched, [result.sessionId]);
});

test("a session started at Axiboard Server's interface gets the IDE as the settings say, as a phone's; an agent's never", async () => {
  const starts = [
    { mode: 'new', projectPath: '/p/app' },
    { mode: 'resume', sessionId: 'claude-1' },
    { mode: 'fork', sessionId: 'claude-1' },
  ];
  // What the client says of it in its options does not count.
  starts.push({ mode: 'new', projectPath: '/p/app', options: { mcpEmulation: false, unattended: false } });
  const emulated = async (settings, trusted) => {
    const { launcher, opened } = setup({ folder: settings });
    for (const spec of starts) await launcher.launch(spec, trusted);
    assert.ok(
      opened.every((call) => call[3].unattended === true),
      "Claude's own question about the folders, whoever starts it",
    );
    return opened.map((call) => call[3].mcpEmulation);
  };
  assert.deepEqual(await emulated({ mcpEmulation: true }, { origin: 'terminal' }), [true, true, true, true]);
  assert.deepEqual(await emulated({ mcpEmulation: false }, { origin: 'terminal' }), [false, false, false, false]);
  assert.deepEqual(await emulated(null, { origin: 'terminal' }), [false, false, false, false]);
  assert.deepEqual(await emulated({ mcpEmulation: true }, { origin: 'phone' }), [true, true, true, true]);
  assert.deepEqual(await emulated({ mcpEmulation: true }, { launch: { launchedBy: 'another' } }), [false, false, false, false]);
});

test('where the user starts a session from is said by the main process alone, and only of a new one', async () => {
  const { launcher, opened } = setup();
  const spec = { mode: 'new', projectPath: '/p/app', options: { model: 'opus', origin: 'voice' } };
  await launcher.launch(spec, { origin: 'phone' });
  await launcher.launch(spec);
  await launcher.launch({ mode: 'fork', sessionId: 'claude-1' }, { origin: 'phone' });
  await launcher.launch({ mode: 'resume', sessionId: 'claude-1' }, { origin: 'phone' });
  await launcher.launch({ mode: 'new', projectPath: '/p/app', runtime: 'terminal' }, { origin: 'phone' });
  assert.deepEqual(
    opened.map((call) => call[3].origin),
    ['phone', undefined, 'phone', undefined, undefined],
  );
});

test('a session started from a device has its changes reviewed as Settings say, and a scheduled one never', async () => {
  const modes = [
    [{ mode: 'new', projectPath: '/p/app', options: { model: 'opus', mcpEmulation: false } }, { origin: 'phone' }],
    [{ mode: 'new', projectPath: '/p/app' }, { origin: 'terminal' }],
    [{ mode: 'resume', sessionId: 'claude-1' }, { origin: 'phone' }],
    [{ mode: 'new', projectPath: '/p/app' }, { origin: 'voice' }],
    [{ mode: 'new', projectPath: '/p/app', scheduleId: 's1' }, { origin: 'phone' }],
  ];
  for (const [settings, wanted] of [
    [{ mcpEmulation: true }, [true, true, true, false, false]],
    [{ mcpEmulation: false }, [false, false, false, false, false]],
    [{}, [false, false, false, false, false]],
  ]) {
    const { launcher, opened } = setup({ settings });
    for (const [spec, trusted] of modes) await launcher.launch(spec, trusted);
    assert.deepEqual(
      opened.map((call) => call[3].mcpEmulation),
      wanted,
    );
  }
});

test('a plain terminal can be started too', async () => {
  const { launcher, opened } = setup();
  await launcher.launch({ mode: 'new', projectPath: '/p/app', runtime: 'terminal' });
  assert.deepEqual(opened[0][3], { type: 'terminal' });
});

test('a phone starts no CLI the user added: the id it sends with a terminal is dropped', async () => {
  const { launcher, opened } = setup();
  await launcher.launch({ mode: 'new', projectPath: '/p/app', runtime: 'terminal', otherCliId: 'mine', otherCli: { id: 'mine', name: 'Mine' } }, { origin: 'phone' });
  assert.deepEqual(opened[0][3], { type: 'terminal' });
});

test('resume keeps the id and the CLI that wrote the session', async () => {
  const { launcher, opened } = setup();
  assert.deepEqual(await launcher.launch({ mode: 'resume', sessionId: 'codex-1' }), { sessionId: 'codex-1' });
  const [id, path, isNew, options] = opened[0];
  assert.deepEqual([id, path, isNew, options.runtime], ['codex-1', '/p/api', false, 'codex']);
});

test('a resume and a fork take the prompt to the CLI', async () => {
  const { launcher, opened } = setup();
  await launcher.launch({ mode: 'resume', sessionId: 'claude-1', initialPrompt: 'Go on' });
  await launcher.launch({ mode: 'fork', sessionId: 'codex-1', initialPrompt: 'Try it' });
  await launcher.launch({ mode: 'resume', sessionId: 'claude-1' });
  await launcher.launch({ mode: 'new', projectPath: '/p/app', runtime: 'terminal', initialPrompt: 'ls' });
  assert.deepEqual(
    opened.map((call) => call[3].initialPrompt),
    ['Go on', 'Try it', undefined, undefined],
  );
});

test('resuming a session that is already running only says so', async () => {
  const active = new Map([['temp', { realSessionId: 'claude-1', exited: false }]]);
  const { launcher, opened } = setup({ active });
  assert.deepEqual(await launcher.launch({ mode: 'resume', sessionId: 'claude-1' }), { sessionId: 'claude-1', alreadyRunning: true });
  assert.equal(opened.length, 0);
});

test('fork starts a new id from the source, on the source CLI', async () => {
  const { launcher, opened } = setup();
  const result = await launcher.launch({ mode: 'fork', sessionId: 'codex-1' });
  const [id, path, isNew, options] = opened[0];
  assert.notEqual(id, 'codex-1');
  assert.equal(id, result.sessionId);
  assert.deepEqual([path, isNew, options.forkFrom, options.runtime], ['/p/api', true, 'codex-1', 'codex']);
});

test('errors come back as errors', async () => {
  const { launcher } = setup({ openResult: { ok: false, error: 'Session is archived. Unarchive it before resuming.' } });
  assert.deepEqual(await launcher.launch({ mode: 'resume', sessionId: 'claude-1' }), { error: 'Session is archived. Unarchive it before resuming.' });
  assert.deepEqual(await launcher.launch({ mode: 'resume', sessionId: 'missing' }), { error: 'This session has no saved conversation to go on from. Start a new session.' });
  assert.deepEqual(await launcher.launch({ mode: 'new' }), { error: 'A new session needs a folder' });
  assert.deepEqual(await launcher.launch({ mode: 'other' }), { error: 'Unknown launch mode: other' });
});

test('a session started on a plan item or by a schedule says so, as from the window', async () => {
  const { launcher, opened } = setup();
  await launcher.launch({ mode: 'new', projectPath: '/p/app', projectId: 'proj', initialPrompt: 'Work on Phase 2', planItem: { file: 'plan', itemText: 'Phase 2: API' } });
  assert.deepEqual(opened[0][3].planItem, { file: 'plan', itemText: 'Phase 2: API' });
  await launcher.launch({ mode: 'new', projectPath: '/p/app', initialPrompt: 'Nightly check', scheduleId: 'sched-1' });
  assert.equal(opened[1][3].scheduleId, 'sched-1');
  await launcher.launch({ mode: 'new', projectPath: '/p/app', planItem: { file: 'plan', itemText: 'x' } });
  assert.equal(opened[2][3].planItem, undefined, 'a plan item belongs to a project');
});

test('running a schedule now starts it as the window does, with its own options', async () => {
  const opened = [];
  const launcher = createSessionLauncher({
    openTerminal: async (...args) => {
      opened.push(args);
      return { ok: true };
    },
    effectiveSettings: () => ({ permissionMode: 'acceptEdits', model: 'opus' }),
    sessionConfig,
    getCachedSession: () => null,
    activeSessions: new Map(),
    onLaunched: () => {},
    resolveScheduleLaunch: (id) => (id === 'nightly' ? { schedule: { id: 'nightly', prompt: 'Check the build', sessionConfig: { claude: { model: 'sonnet' } } }, target: { projectPath: '/p/app', projectId: 'proj', trackId: 't1' }, runtime: 'claude' } : { error: 'Schedule not found' }),
  });
  const result = await launcher.runSchedule('nightly');
  assert.match(result.sessionId, /^[0-9a-f-]{36}$/);
  const [, path, isNew, options] = opened[0];
  assert.deepEqual([path, isNew], ['/p/app', true]);
  assert.equal(options.model, 'sonnet', "the schedule's own choice wins");
  assert.equal(options.permissionMode, 'acceptEdits');
  assert.deepEqual([options.initialPrompt, options.scheduleId, options.projectId, options.trackId], ['Check the build', 'nightly', 'proj', 't1']);
  assert.deepEqual(await launcher.runSchedule('missing'), { error: 'Schedule not found' });
});

test("Run now at Axiboard Server's interface gets the IDE as the window's does: a task's own no stands", async () => {
  const opened = [];
  const launcher = createSessionLauncher({
    openTerminal: async (...args) => {
      opened.push(args);
      return { ok: true };
    },
    effectiveSettings: () => ({ mcpEmulation: true }),
    sessionConfig,
    getCachedSession: () => null,
    activeSessions: new Map(),
    resolveScheduleLaunch: (id) => ({ schedule: { id, sessionConfig: id === 'imported' ? { claude: { mcpEmulation: false } } : {} }, target: { projectPath: '/p/app' } }),
  });
  await launcher.runSchedule('imported', { origin: 'terminal' });
  await launcher.runSchedule('nightly', { origin: 'terminal' });
  assert.deepEqual(
    opened.map((call) => call[3].mcpEmulation),
    [false, true],
  );
});

test('a trusted caller sets the launch, a phone cannot', async () => {
  const { launcher, opened } = setup();
  await launcher.launch({ mode: 'new', projectPath: '/p/app', options: { launch: { launchedBy: 'x' } } });
  assert.equal(opened[0][3].launch, undefined);
  await launcher.launch({ mode: 'new', projectPath: '/p/app' }, { launch: { launchedBy: 'p1' } });
  assert.equal(opened[1][3].launch.launchedBy, 'p1');
});

test('only the computer asks for the trust of the attached folders to be renewed', async () => {
  const { launcher, opened } = setup();
  await launcher.launch({ mode: 'new', projectPath: '/p/app', options: { renewTrust: true } });
  assert.equal('renewTrust' in opened[0][3], false);
  await launcher.launch({ mode: 'new', projectPath: '/p/app' }, { renewTrust: true });
  assert.equal(opened[1][3].renewTrust, true);
});

test('the session a new one continues is said by the computer alone', async () => {
  const { launcher, opened } = setup();
  await launcher.launch({ mode: 'new', projectPath: '/p/app' }, { continueFrom: 'claude-1' });
  assert.equal(opened[0][3].continueFrom, 'claude-1');
});

test("a launch in the options of a spec is dropped in every mode, without changing the caller's object", async () => {
  const { launcher, opened } = setup();
  for (const spec of [
    { mode: 'new', projectPath: '/p/app', options: { model: 'opus', launch: { launchedBy: 'x' } } },
    { mode: 'resume', sessionId: 'claude-1', options: { model: 'opus', launch: { launchedBy: 'x' } } },
    { mode: 'fork', sessionId: 'claude-1', options: { model: 'opus', launch: { launchedBy: 'x' } } },
  ]) {
    const before = JSON.stringify(spec);
    await launcher.launch(spec);
    assert.equal(JSON.stringify(spec), before, `${spec.mode}: the caller's spec is left as it was`);
    assert.deepEqual(spec.options.launch, { launchedBy: 'x' });
  }
  assert.equal(opened.length, 3);
  for (const call of opened) {
    assert.equal(Object.hasOwn(call[3], 'launch'), false);
    assert.equal(call[3].model, 'opus', 'the other options stay');
  }
});

test('a spec cannot name a session to continue, which would give the new one that session to read', async () => {
  const { launcher, opened } = setup();
  for (const spec of [
    { mode: 'new', projectPath: '/p/app', options: { model: 'opus', continueFrom: 'claude-1' } },
    { mode: 'resume', sessionId: 'claude-1', options: { model: 'opus', continueFrom: 'codex-1' } },
    { mode: 'fork', sessionId: 'claude-1', options: { model: 'opus', continueFrom: 'codex-1' } },
  ])
    await launcher.launch(spec);
  assert.equal(opened.length, 3);
  for (const [, , , options] of opened) assert.deepEqual([options.model, 'continueFrom' in options], ['opus', false]);
});

test('a trusted launch wins over one smuggled in the options, and reaches a fork', async () => {
  const { launcher, opened } = setup();
  await launcher.launch({ mode: 'fork', sessionId: 'claude-1', options: { launch: { launchedBy: 'evil' } } }, { launch: { launchedBy: 'p1', squadId: 's', squadName: 'n' } });
  assert.deepEqual(opened[0][3].launch, { launchedBy: 'p1', squadId: 's', squadName: 'n' });
  assert.equal(opened[0][2], true);
});

test('without a trusted launch the options carry none', async () => {
  const { launcher, opened } = setup();
  await launcher.launch({ mode: 'new', projectPath: '/p/app' });
  await launcher.launch({ mode: 'new', projectPath: '/p/app' }, {});
  await launcher.launch({ mode: 'new', projectPath: '/p/app' }, null);
  for (const call of opened) assert.equal(Object.hasOwn(call[3], 'launch'), false);
});

test('a plain terminal gets no launch', async () => {
  const { launcher, opened } = setup();
  await launcher.launch({ mode: 'new', projectPath: '/p/app', runtime: 'terminal' }, { launch: { launchedBy: 'p1' } });
  assert.deepEqual(opened[0][3], { type: 'terminal' });
});

test('a fork started from the phone is told its final id, and the CLI is started with that id', async () => {
  const claude = require(srcPaths.file('harnesses/claude'));
  const { launcher, opened } = setup();
  const result = await launcher.launch({ mode: 'fork', sessionId: 'claude-1' });
  const [id, , isNew, options] = opened[0];
  assert.match(result.sessionId, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/, 'a new, valid UUID');
  assert.notEqual(result.sessionId, 'claude-1');
  assert.equal(result.sessionId, id, 'the reply is the id the session runs under');
  const args = claude.buildLaunchArgs({ sessionId: id, isNew, options });
  assert.deepEqual(args.slice(args.indexOf('--resume'), args.indexOf('--resume') + 5), ['--resume', 'claude-1', '--fork-session', '--session-id', result.sessionId]);
});

const WAYS = [
  { mode: 'new', projectPath: '/p/app' },
  { mode: 'resume', sessionId: 'claude-1' },
  { mode: 'fork', sessionId: 'claude-1' },
];

/** The options a session opens with when a phone sends `options`, in a folder with these settings. */
async function openedWith(folder, spec) {
  const { launcher, opened } = setup({ folder });
  await launcher.launch(spec, { origin: 'phone' });
  return opened[0];
}

test("what a client leaves out of a session's options is the folder's, so that Claude starts in the folder's mode", async () => {
  const claude = require(srcPaths.file('harnesses/claude'));
  for (const way of WAYS) {
    for (const sent of [{}, { worktree: false }, { model: 'haiku' }]) {
      const said = `${way.mode} ${JSON.stringify(sent)}`;
      const [sessionId, , isNew, options] = await openedWith({ permissionMode: 'default', model: 'opus' }, { ...way, options: sent });
      const args = claude.buildLaunchArgs({ sessionId, isNew, options });
      assert.equal(args[args.indexOf('--permission-mode') + 1], 'default', said);
      assert.equal(options.model, sent.model ?? 'opus', said);
    }
  }
});

test('what a client sends stays as it is, no mode at all too', async () => {
  for (const way of WAYS) {
    const [, , , options] = await openedWith({ permissionMode: 'default', model: 'opus', chrome: true }, { ...way, options: { permissionMode: null, model: '', chrome: false } });
    assert.deepEqual([options.permissionMode, options.model, options.chrome], [null, '', false], way.mode);
  }
});

test('only a new session takes from the folder what is read when one starts: a fork would get a worktree of its own', async () => {
  const folder = { permissionMode: 'default', worktree: true, worktreeName: 'wt', claudeConfigDir: '/acc' };
  for (const way of WAYS) {
    const [, , , options] = await openedWith(folder, { ...way, options: {} });
    const taken = ['worktree', 'worktreeName', 'claudeConfigDir'].map((key) => options[key]);
    assert.deepEqual(taken, way.mode === 'new' ? [true, 'wt', '/acc'] : [undefined, undefined, undefined], way.mode);
  }
});

test('a folder that runs without checks does not pass that on to a client that left it out: its form showed something else', async () => {
  for (const way of WAYS) {
    for (const sent of [{}, { worktree: false }, { model: 'haiku' }, { permissionMode: 'default' }, { codexSandbox: 'read-only' }]) {
      const said = `${way.mode} ${JSON.stringify(sent)}`;
      const [, , , bypass] = await openedWith({ permissionMode: 'bypassPermissions', model: 'opus' }, { ...way, options: sent });
      assert.deepEqual([bypass.permissionMode, bypass.model], [sent.permissionMode, sent.model ?? 'opus'], said);
      const [, , , skips] = await openedWith({ permissionMode: 'acceptEdits', dangerouslySkipPermissions: true }, { ...way, options: sent });
      assert.deepEqual([skips.permissionMode, skips.dangerouslySkipPermissions], [sent.permissionMode ?? 'acceptEdits', undefined], said);
    }
  }
});

test("Codex's full access is not passed on either, and a narrower sandbox is", async () => {
  const codex = require(srcPaths.file('harnesses/codex'));
  for (const [folder, sandbox] of [
    ['danger-full-access', undefined],
    ['workspace-write', 'workspace-write'],
  ]) {
    for (const way of [
      { mode: 'new', projectPath: '/p/api', runtime: 'codex' },
      { mode: 'resume', sessionId: 'codex-1' },
      { mode: 'fork', sessionId: 'codex-1' },
    ]) {
      const [sessionId, , isNew, options] = await openedWith({ codexSandbox: folder }, { ...way, options: {} });
      assert.equal(options.codexSandbox, sandbox, `${way.mode} ${folder}`);
      assert.equal(codex.buildLaunchArgs({ sessionId, isNew, options }).join(' ').includes('danger-full-access'), false, way.mode);
    }
  }
});

test('with no options at all a session starts as the folder says, in Bypass too', async () => {
  for (const way of WAYS) {
    const [, , , options] = await openedWith({ permissionMode: 'bypassPermissions', codexSandbox: 'danger-full-access', dangerouslySkipPermissions: true }, way);
    assert.deepEqual([options.permissionMode, options.codexSandbox, options.dangerouslySkipPermissions], ['bypassPermissions', 'danger-full-access', true], way.mode);
  }
});

test("a task's options are its own, and take nothing more from the folder", async () => {
  const [, , , options] = await openedWith({ permissionMode: 'default', model: 'opus' }, { mode: 'new', projectPath: '/p/app', scheduleId: 'nightly', options: { model: 'haiku' } });
  assert.deepEqual([options.model, 'permissionMode' in options], ['haiku', false]);
});

test('a launch that another one was faster than says which session is open, under the id it has now', async () => {
  // What open-terminal answers when it reattaches. The session opened meanwhile, so it was not running before.
  const launchWhile = async (opens, before = []) => {
    const active = new Map(before);
    const launched = [];
    const launcher = createSessionLauncher({
      openTerminal: async () => {
        for (const [key, session] of opens) active.set(key, session);
        return { ok: true, reattached: true, mcpActive: false, ideLost: false };
      },
      effectiveSettings: () => ({}),
      sessionConfig,
      activeSessions: active,
      getCachedSession: (id) => ({ sessionId: id, projectPath: '/p/app', runtime: 'claude' }),
      onLaunched: (id) => launched.push(id),
    });
    return [await launcher.launch({ mode: 'resume', sessionId: 'one' }), launched];
  };
  const answer = (id) => [{ sessionId: id, alreadyRunning: true }, [id]];
  assert.deepEqual(await launchWhile([['one', { launchedAs: 'one' }]]), answer('one'));
  assert.deepEqual(await launchWhile([['key', { realSessionId: 'one' }]]), answer('key'));
  // Its id changed before this launch was over. Another one left that id long ago.
  assert.deepEqual(await launchWhile([['two', { launchedAs: 'one', realSessionId: 'two' }]], [['older', { launchedAs: 'one', realSessionId: 'older' }]]), answer('two'));
  // It has ended since: there is only the id that was asked for.
  assert.deepEqual(await launchWhile([['two', { launchedAs: 'one', exited: true }]]), answer('one'));
});

test('the command of a worktree is held for this launch only, never among the options, which are saved and may come from a client', async () => {
  const prefixes = [];
  const opened = [];
  const launcher = createSessionLauncher({
    openTerminal: async (sessionId, _path, _isNew, options) => {
      opened.push(options);
      prefixes.push(postCreatePrefix(sessionId, '/bin/sh', undefined, 'linux'));
      return { ok: true };
    },
    effectiveSettings: () => ({}),
    sessionConfig,
    getCachedSession: () => ({ projectPath: '/p/tree', runtime: 'claude' }),
    activeSessions: new Map(),
  });
  const setup = { command: 'npm ci', mainPath: '/p/app', worktreePath: '/p/tree', branch: 'x' };
  const { sessionId } = await launcher.launch({ mode: 'new', projectPath: '/p/tree' }, { setup });
  assert.match(prefixes[0], /'npm ci'/);
  assert.equal(JSON.stringify(opened[0]).includes('npm ci'), false);
  // The session died during the command and is started again, then a client writes a setup of its own.
  await launcher.launch({ mode: 'resume', sessionId });
  await launcher.launch({ mode: 'new', projectPath: '/p/tree', options: { setup } });
  assert.deepEqual(prefixes.slice(1), ['', '']);
});
