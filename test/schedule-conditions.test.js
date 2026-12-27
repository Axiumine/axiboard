// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The condition of a scheduled task: what is saved, what a row shows of it, and the pause while conditions are off.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { setup } = require('../testing/projects-fixture');

const projects = require(srcPaths.file('projects'));
const { normalizeCondition, parseState, freshHeads, newsOf, mergeState, dayOf } = require(srcPaths.file('schedules/condition'));
const { createCheckStore } = require(srcPaths.file('schedules/check-store'));

const NEW_COMMITS = { commits: true, checks: false, pulls: false, command: null };

function memoryDatabase() {
  const database = new DatabaseSync(':memory:');
  database.exec('CREATE TABLE schedules (id TEXT PRIMARY KEY, lastRunAt TEXT, lastSessionId TEXT)');
  return database;
}

/** The fake db with a real table of conditions; `global` are the settings, changed in place. */
function withConditions() {
  const database = memoryDatabase();
  const global = {};
  const t = setup({ global, database });
  // The fixture copies the settings it is given: its own object is the one to change.
  const settings = t.db.getSetting('global');
  const make = (over) => projects.createSchedule({ name: 'Review', prompt: 'x', cwd: t.root, every: 'day', atHour: 9, ...over }).schedule;
  const saved = (id) => database.prepare('SELECT * FROM schedule_checks WHERE scheduleId = ?').get(id);
  return { ...t, database, settings, make, saved };
}

test('a condition is any of its signals, and one with none is no condition', () => {
  assert.deepEqual(normalizeCondition({ commits: true, extra: 1 }), NEW_COMMITS);
  assert.deepEqual(normalizeCondition({ checks: true, pulls: true }), { commits: false, checks: true, pulls: true, command: null });
  assert.deepEqual(normalizeCondition({ command: '  git log -1  ' }), { ...NEW_COMMITS, commits: false, command: 'git log -1' });
  for (const none of [null, undefined, 'commits', [], {}, { commits: 'yes' }, { command: '   ' }, { command: 3 }]) {
    assert.equal(normalizeCondition(none), null, JSON.stringify(none));
  }
});

test('a saved state is read back by folder, and only what has the right shape', () => {
  assert.equal(parseState(null), null);
  assert.equal(parseState('[1]'), null);
  const state = { '/r': { local: ['a', 3], remote: [], failing: ['b'], pulls: 0, pipelines: 'x', extra: 1 }, '': { command: 'hash' } };
  assert.deepEqual(parseState(JSON.stringify(state)), { '/r': { local: ['a'], remote: [], failing: ['b'], pulls: 0 }, '': { command: 'hash' } });
});

test('a head is fresh when no saved one names it, on the sides read before only', () => {
  assert.deepEqual(freshHeads({ local: ['a'], remote: ['b'] }, { local: ['b', 'c'], remote: ['a', 'c', 'd'] }), { fresh: ['c', 'd'], known: ['a', 'b'] });
  assert.deepEqual(freshHeads({ local: [] }, { local: ['a'], remote: ['b'] }), { fresh: ['a'], known: [] });
  assert.deepEqual(freshHeads({}, { local: ['a'], remote: ['b'] }), { fresh: [], known: [] });
  assert.deepEqual(freshHeads({ local: ['a'], remote: [] }, {}), { fresh: [], known: ['a'] });
});

test('a missing key is taken without news; an empty one read is something to compare with', () => {
  const read = { '/r': { failing: ['a'], pulls: 5, pipelines: 5 }, '': { command: 'h' } };
  assert.deepEqual(newsOf({}, read, false), []);
  assert.deepEqual(newsOf({ '/r': { failing: [], pulls: 0, pipelines: 0 }, '': { command: 'old' } }, read, false), ['failed checks', 'updated pull requests', "the command's output changed"]);
  assert.deepEqual(newsOf({ '/r': { pipelines: 0 } }, read, true), ['new commits', 'failed checks']);
  assert.deepEqual(newsOf({ '/r': { failing: ['a'], pulls: 9, pipelines: 9 }, '': { command: 'h' } }, read, false), []);
  assert.deepEqual(newsOf({ '/r': { failing: [], pulls: 0 }, '': { command: 'h' } }, { '/r': {} }, false), []);
});

test('what is read replaces what was saved, what is not stays, and a mark never goes down', () => {
  const saved = { '/r': { local: ['a'], remote: ['b'], pulls: 9, pipelines: 2 }, '/gone': { local: ['z'] } };
  assert.deepEqual(mergeState(saved, { '/r': { local: ['c'], pulls: 4, pipelines: 7 }, '': { command: 'h' } }), { '/r': { local: ['c'], remote: ['b'], pulls: 9, pipelines: 7 }, '/gone': { local: ['z'] }, '': { command: 'h' } });
  assert.deepEqual(mergeState(null, { '/r': { pulls: 1 } }), { '/r': { pulls: 1 } });
});

test('the day of the limit is the local one', () => {
  assert.equal(dayOf(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});

test('who listens hears of a new or changed condition, not of the same one or a removed one', () => {
  const t = withConditions();
  try {
    const heard = [];
    projects.onConditionSaved((id) => heard.push(id));
    const task = t.make({ condition: { commits: true } });
    projects.updateSchedule(task.id, { condition: { commits: true } });
    projects.updateSchedule(task.id, { condition: { pulls: true } });
    projects.updateSchedule(task.id, { condition: null });
    t.make({});
    assert.deepEqual(heard, [task.id, task.id]);
  } finally {
    projects.onConditionSaved(() => {});
    t.cleanup();
  }
});

test('a repeating task keeps the condition it is given, and shows it', () => {
  const t = withConditions();
  try {
    const task = t.make({ condition: { commits: true } });
    assert.deepEqual([task.condition, task.lastCheck, task.conditionsOff], [NEW_COMMITS, null, false]);
    assert.deepEqual(projects.listSchedules()[0].condition, NEW_COMMITS);
    const plain = t.make({ condition: {} });
    assert.deepEqual([plain.condition, plain.lastCheck, plain.conditionsOff], [null, null, false]);
    assert.equal(t.saved(plain.id), undefined);
  } finally {
    t.cleanup();
  }
});

test('a change of the condition alone is saved and told, and starts over; the same one again touches nothing', () => {
  const t = withConditions();
  try {
    const task = t.make({ condition: { commits: true } });
    t.database.prepare("UPDATE schedule_checks SET state = '{}', awaiting = 's1', checkedAt = '2026-12-01T09:00:00.000Z', checkedText = 'nothing new'").run();
    assert.deepEqual(projects.listSchedules()[0].lastCheck, { at: '2026-12-01T09:00:00.000Z', text: 'nothing new' });
    const told = t.notifications();
    // The dialog sends the condition with every save.
    projects.updateSchedule(task.id, { condition: { commits: true } });
    assert.equal(t.notifications(), told);
    assert.equal(t.saved(task.id).state, '{}');

    const changed = projects.updateSchedule(task.id, { condition: { pulls: true } }).schedule;
    assert.equal(t.notifications(), told + 1);
    assert.deepEqual([changed.condition.pulls, changed.condition.commits, changed.lastCheck], [true, false, null]);
    assert.deepEqual([t.saved(task.id).state, t.saved(task.id).awaiting], [null, null]);

    // A patch without one, as a phone sends it, leaves it.
    assert.equal(projects.updateSchedule(task.id, { name: 'Renamed' }).schedule.condition.pulls, true);
    assert.equal(projects.updateSchedule(task.id, { condition: null }).schedule.condition, null);
    assert.equal(t.saved(task.id), undefined);
  } finally {
    t.cleanup();
  }
});

test('a one-shot has no condition, when it is made as one or becomes one', () => {
  const t = withConditions();
  try {
    const runAt = new Date(Date.now() + 86400000).toISOString();
    assert.equal(t.make({ every: 'once', runAt, condition: { commits: true } }).condition, null);
    const task = t.make({ condition: { commits: true } });
    const once = projects.updateSchedule(task.id, { every: 'once', runAt }).schedule;
    assert.equal(once.condition, null);
    assert.equal(t.saved(task.id), undefined);
    assert.equal(projects.updateSchedule(task.id, { condition: { commits: true } }).schedule.condition, null);
  } finally {
    t.cleanup();
  }
});

test('with conditions off a task that has one is paused and never due; the others are as before', () => {
  const t = withConditions();
  try {
    const at = new Date(2026, 11, 1, 9, 0);
    const conditional = t.make({ condition: { commits: true }, catchUp: true });
    const plain = t.make({ catchUp: true });
    for (const row of t.db.rows.schedules) row.created = new Date(at.getTime() - 86400000).toISOString();
    assert.deepEqual(projects.dueSchedules(at), [conditional.id, plain.id]);

    t.settings.scheduleConditions = false;
    assert.deepEqual(projects.dueSchedules(at), [plain.id]);
    assert.deepEqual(projects.missedSchedules(new Date(at.getTime() + 60000)), [plain.id]);
    assert.deepEqual(t.db.listSchedules().map(projects.schedulePausedReason), ['conditions off', null]);
    assert.deepEqual(
      projects.listSchedules().map((s) => s.conditionsOff),
      [true, false],
    );

    t.db.updateSchedule(conditional.id, { enabled: false });
    assert.equal(projects.schedulePausedReason(t.db.getSchedule(conditional.id)), 'off', 'what was off before says so');
  } finally {
    t.cleanup();
  }
});

test('a condition written in an old schedule file does not count', () => {
  const t = withConditions();
  try {
    const filePath = path.join(t.root, 'schedule-x.md');
    assert.equal(projects.importLegacySchedules([{ filePath, projectPath: t.root, cron: '0 9 * * *', condition: { command: 'echo hi' } }]), 1);
    assert.equal(projects.listSchedules()[0].condition, null);
  } finally {
    t.cleanup();
  }
});

test('the table is made once, over rows it already has', () => {
  const database = memoryDatabase();
  createCheckStore(database).saveCondition('a', NEW_COMMITS);
  assert.deepEqual(createCheckStore(database).get('a'), { condition: NEW_COMMITS, lastCheck: null });
  assert.equal(createCheckStore(database).get('b'), null);
});

// better-sqlite3 is compiled for Electron's ABI: the real database runs under Electron-as-Node, in a data dir of its own.
test('in the app database a row goes with its task or its project, and a run starts it over', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-schedule-checks-'));
  try {
    const run = spawnSync(
      require('electron'),
      [
        '-e',
        `
      const assert = require('node:assert/strict');
      const db = require(${JSON.stringify(srcPaths.file('db'))});
      const store = require(${JSON.stringify(srcPaths.file('schedules/check-store'))}).createCheckStore(db.database);
      const at = '2026-12-01T09:00:00.000Z';
      db.insertProject({ id: 'p', name: 'P', slug: 'p', root: '/p', created: at, modified: at });
      for (const [id, projectId] of [['folder', null], ['project', 'p']]) {
        db.insertSchedule({ id, projectId, name: id, cwd: '/w', prompt: 'x', every: 'day', created: at });
        store.saveCondition(id, ${JSON.stringify(NEW_COMMITS)});
      }
      db.database.prepare("UPDATE schedule_checks SET state = '{}'").run();
      db.recordScheduleRun('folder', 'session-1', at);
      const row = () => db.database.prepare("SELECT state, awaiting FROM schedule_checks WHERE scheduleId = 'folder'").get();
      assert.deepEqual(row(), { state: null, awaiting: 'session-1' });
      db.deleteSchedule('folder');
      assert.equal(store.get('folder'), null);
      db.deleteProject('p');
      assert.equal(store.get('project'), null);
      db.closeDb();
    `,
      ],
      { cwd: path.join(__dirname, '..'), env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', AXIBOARD_DATA_DIR: dir }, encoding: 'utf8' },
    );
    assert.equal(run.status, 0, run.stderr);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
