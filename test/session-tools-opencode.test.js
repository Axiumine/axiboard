// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// OpenCode: the tools come from the app, after a start through its launch script (opencode-tools.ts).
const srcPaths = require('../testing/paths');
const { inApp } = require('./helpers/session-tools-world');
const { test: plainTest } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// --- OpenCode: the tools come from the app, after a start through the launch script (opencode-tools.js) ---

inApp('an OpenCode session with the tools starts through its launch script, and OpenCode gets what it got before', async (world) => {
  const { db, folders, fs, path, harnesses } = world;
  const app = await world.start();
  fs.writeFileSync(path.join(folders.app, 'local.sh'), 'PROJECT_VALUE=1\n');
  await app.open('oc', { runtime: 'opencode', projectId: 'p1', initialPrompt: "it's\nhere" });
  const started = app.started.at(-1);
  const command = started.args.at(-1);
  const script = path.join(db.DATA_DIR, 'opencode-launch', 'opencode-launch.sh');
  assert.ok(command.startsWith(`set -a; . '${path.join(folders.app, 'local.sh')}'; set +a; { set -- `), 'its environment comes first');
  assert.ok(command.includes(`/bin/sh '${script}' '${path.join(db.DATA_DIR, 'opencode-launch')}/`), command);
  assert.equal(fs.statSync(script).mode & 0o777, 0o600);
  const cli = world.runCli(started);
  assert.deepEqual(cli.args, harnesses.getHarness('opencode').buildLaunchArgs(app.inputs.at(-1)), 'the same arguments as without the script');
  assert.deepEqual(cli.args.slice(2), ['--prompt', "it's\nhere"]);
  assert.equal(app.sessionOf('oc').opencode.openCodeId, app.inputs.at(-1).sessionId, 'tracked under the id OpenCode will have');
  assert.equal(app.sessionOf('oc').opencode.tools, true);
  // Off for the folder: as before, without the script.
  db.setSetting(`project:${folders.other}`, { agentSessions: false });
  await app.open('oc-off', { runtime: 'opencode', folder: folders.other });
  assert.equal(app.started.at(-1).args.at(-1), `${world.fakeCli} '--session' '${app.inputs.at(-1).sessionId}'`);
  assert.equal(app.sessionOf('oc-off').opencode.tools, false);
  assert.deepEqual(app.errors, []);
});

inApp('an OpenCode session that another session starts gets its prompt with one Task line, through the script, with local.sh', async (world) => {
  const { folders, fs, path } = world;
  const app = await world.start();
  fs.writeFileSync(path.join(folders.app, 'local.sh'), 'PROJECT_VALUE=1\n');
  const lead = await app.cli('lead', { projectId: 'p1', mcpEmulation: false });
  const child = await world.use(lead, 'start_session', { prompt: 'Do it', cli: 'opencode' });
  assert.equal(child.error, undefined);
  const command = app.started.at(-1).args.at(-1);
  assert.ok(command.includes('opencode-launch.sh'), command);
  assert.ok(command.startsWith(`set -a; . '${path.join(folders.app, 'local.sh')}'; set +a; `), command);
  const cli = world.runCli(app.started.at(-1));
  assert.deepEqual(cli.args.slice(2), ['--prompt', 'Task:\nDo it']);
  assert.deepEqual(app.errors, []);
});

inApp('a required OpenCode start (a model chosen) is refused before it starts where the script cannot run, and ended when it fails', async (world) => {
  const { db } = world;
  const NOT_STARTED = 'Axiboard could not set the model for this OpenCode session, so it was not started.';
  const fish = await world.start({ shell: '/opt/none/fish' });
  const before = fish.started.length;
  assert.deepEqual(world.plain(await fish.open('m1', { runtime: 'opencode', projectId: 'p1', opencodeModel: 'p/m' })), { ok: false, error: NOT_STARTED });
  assert.equal(fish.started.length, before, 'nothing started');
  assert.equal(fish.activeSessions.has('m1'), false);
  await fish.crash();

  const app = await world.start();
  const tools = app.read('opencodeTools');
  const { started } = tools;
  const terminals = [];
  const { spawnSessionPty } = app.context;
  app.context.spawnSessionPty = (...args) => {
    terminals.push(spawnSessionPty(...args));
    return terminals.at(-1);
  };
  // An effort alone for a new session is for the folder's model, which no service gave before the start: refused at once.
  const before2 = app.started.length;
  assert.deepEqual(world.plain(await app.open('m-alone', { runtime: 'opencode', projectId: 'p1', opencodeEffort: 'high' })), { ok: false, error: NOT_STARTED });
  assert.equal(app.started.length, before2, 'nothing started');
  tools.started = (...args) => {
    started(...args);
    return Promise.resolve({ ok: false, error: NOT_STARTED });
  };
  assert.deepEqual(world.plain(await app.open('m2', { runtime: 'opencode', projectId: 'p1', opencodeModel: 'p/m', opencodeEffort: 'high' })), { ok: false, error: NOT_STARTED });
  assert.ok(app.started.at(-1).args.at(-1).includes("' required "), 'the script waits for the model');
  const [terminal] = terminals;
  assert.equal(terminal.kills, 1, 'its process is ended');
  assert.equal(app.activeSessions.has('m2'), false, 'the session is not open');
  assert.equal(db.getMeta('m2')?.projectId ?? null, null, 'and is filed nowhere');
  const launchDir = world.path.join(db.DATA_DIR, 'opencode-launch');
  assert.equal(world.fs.readdirSync(launchDir).length, 2, 'its launch folder, until its exit');
  terminal.exit();
  assert.deepEqual(world.fs.readdirSync(launchDir), ['opencode-launch.sh']);
  tools.started = (...args) => {
    started(...args);
    return Promise.resolve({ ok: true });
  };
  assert.equal((await app.open('m3', { runtime: 'opencode', projectId: 'p1', opencodeModel: 'p/m' })).ok, true);
  assert.equal(db.getMeta('m3').projectId, 'p1', 'one that could be set is filed as usual');
  assert.ok(app.sessionOf('m3').opencode);
  assert.deepEqual(app.errors, []);
});

inApp('a chosen OpenCode model is checked with its service before the start: a wrong name is refused, and nothing is started or left', async (world) => {
  const { db, folders, fs, path } = world;
  const app = await world.start();
  const tools = app.read('opencodeTools');
  const sentence = 'OpenCode has no model named "p/nope" for this folder. Available: p/m.';
  const asked = [];
  tools.checkChoice = async (input) => {
    asked.push(world.plain(input));
    return { error: sentence };
  };
  const launchDir = path.join(db.DATA_DIR, 'opencode-launch');
  const launchFolders = () => (fs.existsSync(launchDir) ? fs.readdirSync(launchDir).filter((name) => name !== 'opencode-launch.sh') : []);
  const before = app.started.length;
  const refused = await app.handlers['open-terminal'](null, 'm-wrong', folders.app, true, { runtime: 'opencode', projectId: 'p1', opencodeModel: 'p/nope' });
  assert.deepEqual(world.plain(refused), { ok: false, error: sentence });
  assert.equal(app.started.length, before, 'nothing started');
  assert.deepEqual([app.activeSessions.has('m-wrong'), launchFolders(), db.getMeta('m-wrong')?.projectId ?? null], [false, [], null]);
  assert.equal(asked.length, 1);
  assert.match(asked[0].launchId, /^ses_/, 'the id OpenCode will have');
  assert.deepEqual([asked[0].projectPath, asked[0].isNew, asked[0].options.opencodeModel, asked[0].shell], [folders.app, true, 'p/nope', '/bin/sh']);

  // Checked: plan gets what the service said, and the start waits for it.
  tools.checkChoice = async (input) => {
    asked.push(world.plain(input));
    return { model: 'p/m', variant: 'high', isChecked: true };
  };
  const { plan, started } = tools;
  const planned = [];
  tools.plan = (input) => {
    planned.push(world.plain(input));
    return plan(input);
  };
  tools.started = (...args) => {
    started(...args);
    return Promise.resolve({ ok: true });
  };
  assert.equal((await app.open('m-ok', { runtime: 'opencode', projectId: 'p1', opencodeEffort: 'high' })).ok, true);
  assert.deepEqual(planned.at(-1).choice, { model: 'p/m', variant: 'high', isChecked: true });
  assert.ok(app.started.at(-1).args.at(-1).includes("' required "));

  // Without a model or an effort, nothing is asked, as before.
  const count = asked.length;
  assert.equal((await app.open('m-none', { runtime: 'opencode', projectId: 'p1' })).ok, true);
  assert.equal(asked.length, count);
  assert.equal(planned.at(-1).choice, null);

  for (const id of ['m-ok', 'm-none']) await app.exit(id);
  assert.deepEqual(launchFolders(), []);
  assert.deepEqual(app.errors, []);
});

inApp('a required start whose session gets its real id during the wait is filed, linked and counted under that id', async (world) => {
  const { db, projects } = world;
  const app = await world.start();
  const schedule = projects.createSchedule({ name: 'oc', prompt: 'Scheduled', projectId: 'p1', cli: 'opencode', every: 'day' }).schedule.id;
  // OpenCode writes the row while the app waits for the model to be set: resolvePendingLaunches re-keys the session.
  const { getHarness } = app.context;
  app.context.getHarness = (id) => ({ ...getHarness(id), readLaunchSignals: (sid) => ({ sessionId: sid }) });
  const tools = app.read('opencodeTools');
  const { started } = tools;
  tools.started = (key, session, plan) => {
    started(key, session, plan);
    return (async () => {
      await world.turn();
      app.context.resolvePendingLaunches([session.pendingLaunch.tag], 'opencode');
      return { ok: true };
    })();
  };
  const launch = { launchedBy: 'lead', squadId: 'squad-1', squadName: 'opencode-1' };
  const launched = await app.read('sessionLauncher').launch(
    {
      mode: 'new',
      projectPath: world.folders.app,
      projectId: 'p1',
      runtime: 'opencode',
      initialPrompt: 'Do it',
      scheduleId: schedule,
      planItem: { file: 'plan', itemText: 'Phase 1' },
      options: { opencodeModel: 'p/m' },
    },
    { launch },
  );
  assert.equal(launched.error, undefined);
  const realId = app.inputs.at(-1).sessionId; // the id OpenCode was started on, which the row now has
  assert.equal(app.activeSessions.get(realId)?.realSessionId, realId, 're-keyed during the wait');
  const meta = db.getMeta(realId);
  assert.deepEqual([meta?.projectId, meta?.launchedBy, meta?.squadId, meta?.squadName], ['p1', 'lead', 'squad-1', 'opencode-1']);
  assert.deepEqual(
    db.listPlanLinks('p1').map((link) => link.sessionId),
    [realId],
  );
  assert.equal(db.getSchedule(schedule).lastSessionId, realId);
  assert.deepEqual(app.errors, []);
});

inApp('an OpenCode session that herdr-core kept is tracked again at the next start, and its end lets everything go', async (world) => {
  const { db, path, fs } = world;
  const first = await world.start({ engine: 'hc' });
  await first.open('oc-kept', { runtime: 'opencode', projectId: 'p1' });
  const openCodeId = first.inputs.at(-1).sessionId;
  const launchFolder = first.sessionOf('oc-kept').opencode.launchFolder;
  assert.equal(fs.existsSync(launchFolder), true);
  await first.crash();

  const again = await world.start({ engine: 'hc' });
  const kept = again.sessionOf('oc-kept');
  assert.equal(kept.opencode.openCodeId, openCodeId, 'still waiting for its row: its chosen id');
  assert.equal(kept.opencode.tools, true);
  assert.equal(fs.existsSync(launchFolder), false, 'the old launch folder is gone');
  assert.deepEqual(fs.readdirSync(path.join(db.DATA_DIR, 'opencode-launch')), ['opencode-launch.sh']);
  await again.exit('oc-kept');
  assert.equal(kept.opencode, null);
  assert.deepEqual(again.errors, []);
});

void plainTest('a change of the rules saved by the panel or a phone reaches the sessions the guard already checks', (t) => {
  const main = require('../testing/main-startup').startupCode(srcPaths);
  const between = (from, to) => main.slice(main.indexOf(from), main.indexOf(to, main.indexOf(from)));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-follow-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = new Map();
  const errors = [];
  const context = require('node:vm').createContext({
    path,
    require: (name) => require(name.startsWith('.') ? srcPaths.fromMain(name) : name),
    ...require('../testing/main-startup').startupImports(srcPaths),
    ...require(srcPaths.file('launched-settings')),
    ...require(srcPaths.file('resolve-effective-settings')),
    getMeta: () => null,
    getSetting: (key) => store.get(key),
    setSetting: (key, value) => store.set(key, value),
    dbModule: { withImmediateTransaction: (fn) => fn() },
    opencodeTools: { settingsChanged() {} },
    launchableHarnessIds: () => ['claude'],
    shellProfileIdChoices: async () => [],
    log: { error: (...args) => errors.push(args.join(' ')) },
    sessionMcpDir: () => dir,
  });
  require('node:vm').runInContext(
    [between('const { SETTING_DEFAULTS } = require(', '// --- Harness enablement ---'), between('function effectiveSettings(', '// Task processes deliberately live outside activeSessions.'), between("// The command guard's rules, for the Claude sessions", '\n  return {')].join('\n'),
    context,
  );
  // The patcher the panel and a phone save through, as app/settings-wiring.ts makes it.
  const { settingsPatcher: patcher } = require(srcPaths.file('src/main/app/settings-wiring.ts')).createSettingsWiring({
    ipcMain: { handle() {} },
    state: {},
    late: () => ({}),
    launchableHarnessIds: context.launchableHarnessIds,
    harness: {
      stopHarnessWatchers() {},
      startHarnessWatchers() {},
      restartProjectsWatcher() {},
      reconcileCacheFromFilesystem() {},
      notifyRendererProjectsChanged() {},
      emit() {},
      log: context.log,
    },
    patcher: {
      ...context,
      guardRulesChanged: () => require('node:vm').runInContext('guardRulesChanged()', context),
      shellProfileIds: context.shellProfileIdChoices,
      lspManager: { stopAll() {} },
      webContents: { getAllWebContents: () => [] },
      emit() {},
    },
  });
  const patch = (value) => patcher.patch('global', value);
  const rules = path.join(dir, 'forbid.txt');

  return (async () => {
    await patch({ agentSessionsForbid: 'git +stash' });
    assert.deepEqual(fs.readdirSync(dir), [], 'no guarded session yet: nothing is written');
    fs.writeFileSync(rules, 'git +stash');
    await patch({ agentSessionsForbid: 'git +clean' });
    assert.equal(fs.readFileSync(rules, 'utf8'), 'git +clean');
    await patch({ agentSessionsGuard: false });
    await patch({ agentSessionsForbid: '' });
    assert.equal(fs.readFileSync(rules, 'utf8'), require(srcPaths.file('agent-forbid')).DEFAULT_RULES, 'empty: the built-in list');
    assert.deepEqual(errors, []);
  })();
});

void plainTest('every way a setting is saved, and every change OpenCode records, reaches the OpenCode sessions', () => {
  const inModule = (file, from, to) => {
    const text = srcPaths.read(file);
    return text.slice(text.indexOf(from), text.indexOf(to, text.indexOf(from)));
  };
  for (const [where, body] of [
    // set-setting and delete-setting are in ipc/settings.ts, which main.js requires.
    ['set-setting', inModule('src/main/ipc/settings.ts', "ipcMain.handle('set-setting'", "ipcMain.handle('delete-setting'")],
    ['delete-setting', inModule('src/main/ipc/settings.ts', "ipcMain.handle('delete-setting'", '// --- IPC: harnesses ---')],
    // remove-project is in ipc/projects.ts, which main.js requires.
    ['remove-project, which deletes its settings', inModule('src/main/ipc/projects.ts', "ipcMain.handle('remove-project'", 'notifyRendererProjectsChanged();')],
    // The panel's and a phone's patch is in app/settings-wiring.ts.
    ['the patcher, for the panel and a phone', inModule('src/main/app/settings-wiring.ts', 'createSettingsPatcher({', 'harnessIds:')],
  ])
    assert.match(body, /(setSetting\(key, value\)|deleteSetting\(key\)|deleteSetting\('project:' \+ projectPath\));\n\s+opencodeTools\.settingsChanged\(\);/, where);
  // The watchers are in app/harness-watchers.ts, which main.js requires.
  const watchers = srcPaths.read('src/main/app/harness-watchers.ts');
  const inWatchers = (from, to) => watchers.slice(watchers.indexOf(from), watchers.indexOf(to, watchers.indexOf(from)));
  assert.match(inWatchers('function refreshDatabase(', 'function startHarnessWatchers('), /if \(h\.id === 'opencode'\) opencodeTools\.checkMoves\(\);/);
  assert.equal(srcPaths.read('src/main/app/session-control-wiring.ts').split("addSink((channel, args) => {\n      if (channel === 'session-detected') this.opencode.rekey(...args);").length, 2);
});
