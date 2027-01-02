// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The last permissions the user chose in the window, on every road by which a session starts without that window: each
// has them, a folder with a mode of its own keeps it, and no start changes what was chosen.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { lastChoice } = require('../testing/last-choice');
const { APP, addSession, createManageApp, createWorld } = require('../testing/manage-app');
const { createExternalApp } = require('../testing/external-app');
const { createToolsApp, worldOnDisk } = require('../testing/voice-tools');
const { ownGitConfig } = require('../testing/merge-queue-repo');
const { fixerWorld } = require('../testing/merge-queue-fixers');
const night = require('./helpers/unattended-wiring-world');

const { createRunSchedule } = require(srcPaths.file('src/main/manage/run-schedule.ts'));
const { launchSquad } = require(srcPaths.file('squad-launch'));
const { squadLaunchPlan } = require(srcPaths.file('public/squad-presets'));

ownGitConfig();

/** A launcher over the app's own, whose sessions are in this world. */
const launching = (world, { launcher }) => ({
  launch: async (spec, trusted) => {
    const result = await launcher.launch(spec, trusted);
    addSession(world, result.sessionId, { ...trusted.launch, live: { busy: true, runtime: spec.runtime } });
    return result;
  },
});

/** An app whose sessions start others, as the folder's settings let them. */
function manageApp(choice) {
  const world = createWorld(choice.settingsFor(APP));
  world.settings.agentSessions = true;
  return createManageApp(world, { launcher: launching(world, choice), isCliEnabled: () => true, carryClaudeAnswers: async () => ({ ok: true, keys: [] }) });
}

const task = (own) => ({ id: 't', name: 'Nightly', prompt: 'Check the build', trackId: null, sessionConfig: own ? { claude: own } : {} });

/** A session runs a task that is there (run_task). */
async function runTask(choice, own) {
  const run = createRunSchedule({
    db: { getMeta: () => null },
    squadLinks: { chooseName: () => 'nightly', join: () => {} },
    newId: () => 'squad',
    runningSession: () => ({ projectPath: APP }),
    limits: { refusalFor: () => null, quotaRefusal: async () => null },
    settingsFor: choice.settingsFor,
    launcher: choice.launcher,
    live: { noteStarted: (id) => id },
    refuse: (why) => assert.fail(why),
  });
  await run({ id: 'lead' }, task(own), { project: null, folder: APP, cli: 'claude' });
}

/** Each road, to the options its terminal opens with, or those it asks the launcher for where the launcher is the rig's. */
const ROADS = {
  'a session starts one': async (_t, choice) => {
    await manageApp(choice).use('start_session', { prompt: 'Do the work' });
  },
  'a session goes on with one that ended': async (_t, choice) => {
    const app = manageApp(choice);
    addSession(app.world, 'was', { squadId: 'squad', squadName: 'was', launchedBy: 'lead', live: null });
    await app.use('start_session', { prompt: 'Go on', resume: 'was' });
  },
  'a session runs a task': async (_t, choice) => runTask(choice),
  'a task with the defaults of its folder': async (_t, choice) => {
    assert.equal((await choice.launcher.runSchedule('nightly')).error, undefined);
  },
  'a squad': async (_t, choice) => {
    await launchSquad({ launcher: choice.launcher, plan: squadLaunchPlan('pair', 'Fix it', { lead: 'claude', reviewer: 'claude' }), place: { projectPath: APP, projectId: 'p', trackId: null }, newId: () => 'sq' });
  },
  'a phone that says nothing of the options': async (_t, choice) => {
    await choice.launcher.launch({ mode: 'new', projectPath: APP }, { origin: 'phone' });
  },
  'an app outside Axiboard': async (_t, choice) => {
    const world = createWorld(choice.settingsFor(APP));
    world.reply = () => true;
    const app = createExternalApp({}, { world, given: { launcher: launching(world, choice), stopSession: async () => ({ ok: true }) } });
    assert.equal((await app.use('start_session', { project: 'App', prompt: 'Fix it' })).status, 'done');
  },
  'the voice': async (t, choice) => {
    const { world } = worldOnDisk(t);
    Object.assign(world.settings, choice.settingsFor(APP));
    const app = createToolsApp({ world });
    app.conversation.hears('Open claude', 'hand');
    await app.call('start_session', {});
    const [, spec] = app.did.find(([what]) => what === 'launch');
    choice.opened.push(spec.options);
  },
  'the work of the night': async (t, choice) => {
    const h = night.world(t);
    Object.assign(h, { settings: choice.rows, projects: [{ id: 'p', name: 'Shop', root: night.folder('.git') }], defaults: () => choice.launcher.defaultOptions(APP) });
    h.profiles.a = { id: 'a', name: 'Fixer', cli: 'claude', claudeConfigDir: '', approved: true, status: 'active' };
    h.plan = { ok: true, phases: [], todos: [{ id: 't1', text: 'Tidy the cart' }] };
    await h.invoke('hand-over-tonight', { projectId: 'p', profileId: 'a', entryIds: ['t1'], startAt: night.NOW, until: night.NOW + 3_600_000, parallel: 1 });
    await h.tick(() => h.launched.length);
    choice.opened.push(h.launched[0][0].options);
  },
  'a fixer of the merge queue': async (_t, choice) => {
    const w = fixerWorld();
    w.sessions.settingsFor = () => choice.settingsFor(APP);
    const id = await w.rejected();
    w.close('s1');
    await w.fixers.start('p', id);
    choice.opened.push(w.sessions.launched[0].request.options);
  },
};

for (const [road, start] of Object.entries(ROADS)) {
  test(`${road}: it has the last choice, a folder's own mode goes over it, and the choice stays as it was`, async (t) => {
    for (const [own, mode] of [
      [undefined, 'bypassPermissions'],
      [{ permissionMode: 'plan' }, 'plan'],
    ]) {
      await t.test(mode, async (one) => {
        const choice = await lastChoice(undefined, { path: APP, own });
        await start(one, choice);
        assert.ok(choice.opened.length > 0);
        for (const options of choice.opened) assert.equal(options.permissionMode, mode);
        assert.ok(choice.isAsSaved());
      });
    }
  });
}

test('a task with settings of its own keeps them, over the last choice and over the folder', async () => {
  for (const own of [undefined, { permissionMode: 'plan' }]) {
    const choice = await lastChoice(undefined, { path: APP, own });
    await runTask(choice, { permissionMode: 'auto' });
    assert.equal(choice.opened[0].permissionMode, 'auto');
    assert.ok(choice.isAsSaved());
  }
});

test("Codex has its two permissions of the last choice, and Claude's are not touched by them", async () => {
  const choice = await lastChoice({ codexSandbox: 'danger-full-access', codexApproval: 'never' });
  for (const runtime of ['codex', 'claude']) await choice.launcher.launch({ mode: 'new', projectPath: APP, runtime });
  const [codex, claude] = choice.opened;
  assert.deepEqual([codex.codexSandbox, codex.codexApproval, claude.permissionMode], ['danger-full-access', 'never', null]);
});
