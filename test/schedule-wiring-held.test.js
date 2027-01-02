// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// app/schedule-wiring.ts, the starts that wait: the quota reserve, the agent's limit of the week and the preflight of an
// agent's task, asked of the account and the CLI the start would use, with the reason kept in the task's skipped starts.
const paths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { memoryDatabase } = require('../testing/memory-sqlite');

const { createSchedules } = require(paths.file('src/main/app/schedule-wiring.ts'));
const { agentLaunches } = require(paths.file('src/main/agents/agent-launch.ts'));
const { quotaReserve } = require(paths.file('src/main/agents/quota-reserve.ts'));
const { UNATTENDED_DEFAULTS } = require(paths.file('src/main/agents/unattended-settings.ts'));
const { createScheduleTables } = require(paths.file('src/main/db-schema-projects.ts'));
const { createCheckStore } = require(paths.file('src/main/schedules/check-store.ts'));

function rig(t, { row, agent = null, reserve = 0, usage = 0, refusal = null, context, effective, profile = null } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 0 });
  const database = memoryDatabase();
  createScheduleTables(database);
  const h = { database, row: { id: 't', projectId: 'p', ...row }, usageAsked: [], refusalAsked: [], emitted: [], errors: [], due: ['t'], missed: [] };
  quotaReserve.connect({
    settings: () => ({ ...UNATTENDED_DEFAULTS, reserveDay: reserve, reserveNight: reserve }),
    usage: async (...args) => {
      h.usageAsked.push(args);
      return { sessionPercent: usage, weekPercent: 0, resetsAt: null };
    },
    now: () => new Date(),
    agentOver: () => null,
    warn: () => {},
  });
  agentLaunches.connect({ scheduleOf: () => agent, profile: () => profile });
  agentLaunches.checkWith(async (request) => {
    h.refusalAsked.push(request);
    return refusal;
  });
  const clock = createSchedules({
    activeSessions: new Map(),
    addSink: () => {},
    db: { database, getSchedule: () => h.row, getSetting: () => null, listSchedules: () => [] },
    projects: {
      dueSchedules: () => h.due,
      missedSchedules: () => h.missed,
      resolveScheduleLaunch: () => ({ schedule: { name: 'Review', every: 'day' } }),
      schedulePausedReason: () => null,
      resolveScheduleContext: () => context ?? { target: { projectPath: '/fern' } },
    },
    ...(effective && { effectiveSettings: () => effective }),
    emit: () => h.emitted.push(1),
    windowReady: () => true,
    log: { info() {}, warn() {}, error: (...args) => h.errors.push(args) },
    env: {},
  });
  clock.pageLoaded();
  h.start = async () => {
    clock.start();
    t.mock.timers.tick(60_000);
    for (let i = 0; i < 12; i += 1) await Promise.resolve();
  };
  h.minutes = async (count) => {
    for (let minute = 0; minute < count; minute += 1) {
      t.mock.timers.tick(60_000);
      for (let i = 0; i < 12; i += 1) await Promise.resolve();
    }
  };
  h.skips = () =>
    createCheckStore(database)
      .get('t')
      ?.skips?.map(({ text, held }) => [text, held]) ?? [];
  return h;
}

const AGENT = { profileId: 'a', approval: { by: 'user' }, config: { codex: { model: 'x' } } };

test('a task without an agent, with no reserve, starts at once and nothing is read', async (t) => {
  const h = rig(t);
  await h.start();
  assert.deepEqual([h.emitted.length, h.usageAsked.length, h.refusalAsked.length, h.skips()], [1, 0, 0, []]);
});

test('a task over the reserve does not start, and the reason is in its skipped starts, with or without a condition', async (t) => {
  const h = rig(t, { reserve: 50, usage: 80 });
  await h.start();
  assert.equal(h.emitted.length, 0);
  assert.equal(h.skips().length, 1);
  assert.match(h.skips()[0][0], /^Quota reserve: 80%/);
  assert.equal(h.skips()[0][1], true);
  assert.deepEqual(h.usageAsked[0], ['claude', 'p', { agentId: undefined, account: undefined, bySession: undefined }]);
});

test('the reserve reads the CLI the task resolves to and the account the task or its folder names', async (t) => {
  const h = rig(t, { reserve: 50, row: { sessionConfig: { claude: { claudeConfigDir: '/accounts/work' } } } });
  await h.start();
  assert.equal(h.usageAsked[0][2].account, '/accounts/work');
  assert.equal(h.emitted.length, 1);
});

test("the folder's own account is read when the task names none", async (t) => {
  const h = rig(t, { reserve: 50, effective: { claudeConfigDir: '/accounts/folder' } });
  await h.start();
  assert.equal(h.usageAsked[0][2].account, '/accounts/folder');
});

test("the task of an agent is checked with the agent's CLI and permissions before the window starts it", async (t) => {
  const h = rig(t, { agent: AGENT, row: { agentProfileId: 'a' }, context: { target: { projectPath: '/fern' }, runtime: 'codex' }, refusal: 'Codex is not installed.' });
  await h.start();
  assert.deepEqual([h.emitted.length, h.skips()], [0, [['Codex is not installed.', true]]]);
  assert.deepEqual(h.refusalAsked, [{ profileId: 'a', projectId: 'p', projectPath: '/fern', bySession: false, cli: 'codex' }]);
});

test("a task whose prompt a session wrote is checked as the session's, with no account of the agent", async (t) => {
  const h = rig(t, {
    agent: { profileId: 'a', approval: null },
    reserve: 50,
    row: { agentProfileId: 'a', projectId: null, cli: 'gemini', sessionConfig: { claude: { claudeConfigDir: '/accounts/work' } } },
  });
  await h.start();
  assert.equal(h.usageAsked[0][2].bySession, true);
  assert.equal(h.usageAsked[0][1], null);
  assert.deepEqual(h.refusalAsked, [{ profileId: 'a', projectId: null, projectPath: '/fern', bySession: true }]);
  assert.equal(h.emitted.length, 1, 'nothing holds it');
});

test('an agent with a Claude account of the task is checked on that account', async (t) => {
  const h = rig(t, { agent: { ...AGENT, config: { claude: { claudeConfigDir: '/accounts/task' } } }, row: { agentProfileId: 'a' } });
  await h.start();
  assert.equal(h.refusalAsked[0].claudeConfigDir, '/accounts/task');
  assert.equal(h.refusalAsked[0].cli, 'claude');
});

test('a task whose place is gone, or that is gone, is not held: its launch says why itself', async (t) => {
  const gone = rig(t, { reserve: 1, usage: 99, context: { error: 'Project not found' } });
  await gone.start();
  assert.deepEqual([gone.emitted.length, gone.usageAsked.length], [1, 0]);
  t.mock.timers.reset();
  const deleted = rig(t, { reserve: 1, usage: 99 });
  deleted.row = null;
  await deleted.start();
  assert.deepEqual([deleted.emitted.length, deleted.usageAsked.length], [1, 0]);
});

const TICKETS = { commits: false, checks: false, pulls: false, command: 'true' };
const BYPASS = { permissionMode: 'bypassPermissions' };

/** Why a task with this condition did not start. The reserve is over its limit: what Bypass does not hold, it does. */
async function heldFor(t, { condition = TICKETS, allowed = false, ...options }) {
  const h = rig(t, { reserve: 50, usage: 80, ...options });
  const store = createCheckStore(h.database);
  store.saveCondition('t', condition);
  if (allowed) store.allowBypass('t', condition, true);
  await h.start();
  t.mock.timers.reset();
  assert.equal(h.skips()[0][1], true);
  return h.skips()[0][0].startsWith('Quota') ? 'quota' : h.skips()[0][0];
}

test('a task that starts from what others write is held in Bypass until the user says yes, and told how', async (t) => {
  const why = await heldFor(t, { effective: BYPASS });
  assert.match(why, /^Waits for your yes: .*\(Bypass\).*Allow it in the task.*a mode that asks, if its CLI has one\.$/);
  assert.equal(await heldFor(t, { effective: BYPASS, condition: { ...TICKETS, command: null, pulls: true } }), why);
  assert.equal(await heldFor(t, { effective: BYPASS, allowed: true }), 'quota');
  assert.equal(await heldFor(t, { effective: BYPASS, condition: { ...TICKETS, command: null, commits: true } }), 'quota');
  assert.equal(await heldFor(t, { effective: BYPASS, condition: null }), 'quota');
});

test('the mode is the one the session would get: the folder, the task, its CLI and its agent', async (t) => {
  const held = async (options) => (await heldFor(t, options)) !== 'quota';
  assert.equal(await held({ effective: { permissionMode: 'auto' } }), false);
  assert.equal(await held({}), false, 'a folder whose settings are not known');
  assert.equal(await held({ effective: { permissionMode: 'auto', dangerouslySkipPermissions: true } }), true);
  assert.equal(await held({ effective: BYPASS, row: { sessionConfig: { claude: { permissionMode: 'auto' } } } }), false);
  assert.equal(await held({ effective: {}, row: { sessionConfig: { claude: BYPASS } } }), true);
  assert.equal(await held({ effective: { codexSandbox: 'danger-full-access' }, row: { cli: 'codex' } }), true);
  assert.equal(await held({ effective: { ...BYPASS, codexSandbox: 'workspace-write' }, row: { cli: 'codex' } }), false);
  assert.equal(await held({ effective: { dangerouslySkipPermissions: true }, row: { cli: 'opencode' } }), true);
  assert.equal(await held({ effective: {}, row: { cli: 'opencode' } }), true, 'OpenCode asks nothing by itself');
  const agent = { profileId: 'a', approval: { by: 'user', permissions: BYPASS }, config: {} };
  const asAgent = (permissions, effective) => held({ agent, row: { agentProfileId: 'a' }, effective, profile: { id: 'a', cli: 'claude', model: '', effort: '', permissions } });
  assert.equal(await asAgent(BYPASS, { permissionMode: 'auto' }), true);
  assert.equal(await asAgent({ permissionMode: 'default' }, BYPASS), false);
});

test('a caught-up start that is held is one skipped start, however often it is tried again, and its reason is told again once it is gone', async (t) => {
  const h = rig(t, { effective: BYPASS });
  const store = createCheckStore(h.database);
  const times = () => store.get('t').skips?.map((skip) => skip.times) ?? [];
  store.saveCondition('t', TICKETS);
  Object.assign(h, { due: [], missed: ['t'] });
  await h.start();
  await h.minutes(30);
  assert.deepEqual(times(), [1]);
  store.saveCondition('t', { ...TICKETS, command: 'other' });
  assert.deepEqual(times(), [], 'what it waits for changed: the old reasons are gone');
  await h.minutes(3);
  assert.deepEqual(times(), [1]);
  h.due = ['t'];
  await h.minutes(2);
  assert.deepEqual(times(), [3], 'a start that comes due at its own time is another one');
});
