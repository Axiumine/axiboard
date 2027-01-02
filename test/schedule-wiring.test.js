// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// app/schedule-wiring.ts: the clock and the watch over main.ts's sessions, the scheduled tasks and a real repository,
// from the opening of the app to the start, the end of the run and the next look.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { setup } = require('../testing/projects-fixture');

const { run } = require(srcPaths.file('git-exec'));
const projects = require(srcPaths.file('projects'));
const { createSchedules } = require(srcPaths.file('app/schedule-wiring'));

const NOW = new Date(2026, 11, 1, 12, 0).getTime();
const COMMITS = { commits: true };

const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-wiring-')));
test.after(() => fs.rmSync(home, { recursive: true, force: true }));
Object.assign(process.env, { GIT_CONFIG_GLOBAL: path.join(home, 'gitconfig'), GIT_CONFIG_SYSTEM: path.join(home, 'none') });
fs.writeFileSync(path.join(home, 'gitconfig'), '[user]\n name = T\n email = t@example.invalid\n[commit]\n gpgsign = false\n');

let made = 0;
async function repo() {
  made += 1;
  const dir = path.join(home, `repo-${made}`);
  fs.mkdirSync(dir);
  const commit = (subject) => run(['commit', '-q', '--allow-empty', '-m', subject], dir);
  await run(['init', '-q'], dir);
  await commit('first');
  return { dir, commit };
}

/** Real git answers in its own time: waits for it without the mocked timers. */
async function until(done) {
  for (const end = performance.now() + 60_000; performance.now() < end;) {
    if (done()) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error('it did not happen');
}

function wired(t, { effective, before = () => {} } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: NOW });
  const database = new DatabaseSync(':memory:');
  database.exec('CREATE TABLE schedules (id TEXT PRIMARY KEY, lastRunAt TEXT, lastSessionId TEXT)');
  before(database);
  const global = {};
  const fixture = setup({ global, database });
  const settings = fixture.db.getSetting('global');
  // The table the triggers watch, kept in step with the fake one.
  const { insertSchedule, recordScheduleRun } = fixture.db;
  fixture.db.insertSchedule = (row) => {
    insertSchedule(row);
    database.prepare('INSERT INTO schedules (id) VALUES (?)').run(row.id);
  };
  fixture.db.recordScheduleRun = (id, sessionId, at) => {
    recordScheduleRun(id, sessionId, at);
    database.prepare('UPDATE schedules SET lastRunAt = ?, lastSessionId = ? WHERE id = ?').run(at, sessionId, id);
  };
  const sessions = new Map();
  const sinks = [];
  const seen = { due: [], notified: 0, errors: [] };
  const clock = createSchedules({
    activeSessions: sessions,
    addSink: (sink) => sinks.push(sink),
    db: Object.assign(fixture.db, { database }),
    projects,
    emit: (channel, launch) => seen.due.push(launch.schedule.id),
    windowReady: () => true,
    ...(effective && { effectiveSettings: () => effective }),
    log: { info() {}, warn() {}, error: (...args) => seen.errors.push(args) },
    env: { ...process.env, HOME: home, SHELL: '/bin/sh' },
    notify: () => {
      seen.notified += 1;
    },
  });
  t.after(() => fixture.cleanup());
  const row = (id) => database.prepare('SELECT * FROM schedule_checks WHERE scheduleId = ?').get(id);
  /** A task due at every minute that has not run since long ago. */
  const make = (over) => {
    const task = projects.createSchedule({ name: 'Review', prompt: 'x', every: 'day', atHour: 9, catchUp: true, condition: COMMITS, ...over }).schedule;
    fixture.db.rows.schedules.find((s) => s.id === task.id).created = new Date(NOW - 3 * 86400000).toISOString();
    return task.id;
  };
  const event = (channel, ...args) => sinks.forEach((sink) => sink(channel, args));
  clock.pageLoaded();
  return { ...fixture, clock, database, settings, sessions, seen, row, make, event, tick: (ms) => t.mock.timers.tick(ms) };
}

test('a task with a condition is looked at when saved, starts on a commit, and not on the commit of its own run', async (t) => {
  const w = wired(t);
  const { dir, commit } = await repo();
  const id = w.make({ cwd: dir });
  await until(() => w.row(id).checkedText);
  assert.equal(w.row(id).checkedText, 'first look, nothing to compare yet');
  await commit('theirs');
  w.clock.start();
  w.tick(20000);
  await until(() => w.seen.due.length);
  assert.deepEqual(w.seen.due, [id]);
  assert.equal(w.row(id).checkedText, 'started: new commits');
  assert.ok(w.seen.notified >= 2);

  const session = { exited: false };
  w.sessions.set('s1', session);
  projects.recordScheduleRun(id, 's1');
  assert.deepEqual([w.row(id).state, w.row(id).awaiting], [null, 's1']);
  session._cliBusy = true;
  w.event('cli-busy-state', 's1', true);
  await commit('its own');
  // Its background agents still work: the run is not over.
  session._cliBusy = false;
  session._subagentsBusy = true;
  w.event('cli-busy-state', 's1', false);
  w.tick(10000);
  assert.equal(w.row(id).state, null);
  session._subagentsBusy = false;
  // It waits for another session: it goes on by itself.
  session._awaiting = { since: 1, until: 2, for: [] };
  w.event('session-awaiting', 's1', session._awaiting, null);
  w.event('cli-busy-state', 's1', false);
  w.tick(10000);
  assert.equal(w.row(id).state, null);
  delete session._awaiting;
  for (const asking of ['_titleAttention', '_needsAttention', '_statusAttention']) {
    session[asking] = true;
    w.event('cli-subagent-state', 's1', false);
    w.tick(10000);
    assert.equal(w.row(id).state, null, asking);
    session[asking] = false;
  }
  w.event('cli-subagent-state', 's1', false);
  w.tick(10000);
  await until(() => w.row(id).awaiting === null);
  assert.ok(w.row(id).state.includes(dir));
  assert.deepEqual(w.seen.errors, []);
});

test('the clock skips a task whose last run still works, and checks none with conditions off', async (t) => {
  const w = wired(t);
  const { dir } = await repo();
  const plain = w.make({ cwd: dir, condition: null });
  const conditional = w.make({ cwd: dir });
  await until(() => w.row(conditional).checkedText);
  w.sessions.set('s1', { _cliBusy: true });
  projects.recordScheduleRun(plain, 's1');
  w.db.rows.schedules.find((s) => s.id === plain).lastRunAt = new Date(NOW - 3 * 86400000).toISOString();
  w.settings.scheduleConditions = false;
  const before = w.row(conditional).checkedAt;
  w.clock.start();
  w.tick(20000);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(w.seen.due, []);
  assert.equal(w.row(conditional).checkedAt, before);
});

test('a project task looks at the folder it runs in and at the folders of its project', async (t) => {
  const w = wired(t);
  const main = await repo();
  const attached = await repo();
  const at = new Date(NOW).toISOString();
  w.db.insertProject({ id: 'p', name: 'P', slug: 'p', root: main.dir, status: 'active', created: at, modified: at });
  w.db.upsertProjectFolder({ projectId: 'p', path: attached.dir });
  const id = w.make({ projectId: 'p' });
  await until(() => w.row(id).state);
  assert.deepEqual(Object.keys(JSON.parse(w.row(id).state)), [main.dir, attached.dir]);
});

test('a condition saved after the session of the last run is gone waits for nothing', async (t) => {
  const w = wired(t);
  const { dir } = await repo();
  const id = w.make({ cwd: dir });
  await until(() => w.row(id).state);
  projects.recordScheduleRun(id, 'gone');
  projects.updateSchedule(id, { condition: { commits: true, command: 'echo a' } });
  assert.equal(w.row(id).awaiting, null);
  await until(() => w.row(id).state);
});

test('a task deleted while git compares its heads does not start', async (t) => {
  const w = wired(t);
  const { dir, commit } = await repo();
  const id = w.make({ cwd: dir });
  await until(() => w.row(id).checkedText);
  await commit('theirs');
  const real = cp.execFile;
  let asked = false;
  t.mock.method(cp, 'execFile', (file, args, options, done) => {
    if (args[0] === 'rev-list' && w.db.getSchedule(id)) projects.deleteSchedule(id);
    return real(file, args, options, done);
  });
  const get = w.db.getSchedule;
  w.db.getSchedule = (which) => {
    const row = get(which);
    // The last question before a start: whether the task is paused.
    asked ||= !row;
    return row;
  };
  w.clock.start();
  w.tick(20000);
  await until(() => asked);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(w.seen.due, []);
});

test('a task with no place is not read', async (t) => {
  const w = wired(t);
  const { dir } = await repo();
  const id = w.make({ cwd: dir });
  await until(() => w.row(id).state);
  w.sessions.set('s1', { _cliBusy: true });
  projects.recordScheduleRun(id, 's1');
  // Its project is gone from under it: nothing to read, and nothing to throw.
  Object.assign(
    w.db.rows.schedules.find((s) => s.id === id),
    { projectId: 'gone', cwd: null },
  );
  w.event('process-exited', 's1', 0);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(w.row(id).state, null);
  assert.deepEqual(w.seen.errors, []);

  // And one deleted before the end of its run is read.
  const gone = w.make({ cwd: dir });
  await until(() => w.row(gone).state);
  w.sessions.set('s2', { _cliBusy: true });
  projects.recordScheduleRun(gone, 's2');
  w.event('process-exited', 's2', 0);
  projects.deleteSchedule(gone);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(w.seen.errors, []);
});

test('"Test check" looks where the task of the dialog would run, and saves nothing', async (t) => {
  const w = wired(t);
  const { dir, commit } = await repo();
  const first = 'Would not start: first look, nothing to compare yet';
  assert.deepEqual(await w.clock.testCheck({ cwd: dir, condition: COMMITS }), { starts: false, lines: [first] });
  assert.equal(w.database.prepare('SELECT COUNT(*) AS n FROM schedule_checks').get().n, 0);

  const id = w.make({ cwd: dir });
  await until(() => w.row(id).state);
  await commit('theirs');
  const spec = { cwd: dir, scheduleId: id, condition: COMMITS, trackId: '', cli: null };
  assert.deepEqual(await w.clock.testCheck(spec), { starts: true, lines: ['Would start now: new commits'] });
  assert.equal(w.row(id).checkedText, 'first look, nothing to compare yet');

  assert.deepEqual(await w.clock.testCheck({ cwd: dir }), { error: 'Choose what to wait for' });
  assert.deepEqual(await w.clock.testCheck(undefined), { error: 'Choose what to wait for' });
  assert.deepEqual(await w.clock.testCheck({ projectId: 'gone', condition: COMMITS }), { error: 'Project not found' });
  assert.deepEqual(await w.clock.testCheck({ condition: COMMITS }), { error: 'A folder schedule needs a folder' });
});

test('in Bypass a ticket starts the task by itself, also one that a version before this held for the yes of the user', async (t) => {
  const w = wired(t, {
    effective: { permissionMode: 'bypassPermissions' },
    // As the tables were while that version held such tasks.
    before: (database) => {
      database.exec(`CREATE TABLE schedule_checks (scheduleId TEXT PRIMARY KEY, condition TEXT NOT NULL, state TEXT, awaiting TEXT, checkedAt TEXT,
        checkedText TEXT, runDay TEXT, runCount INTEGER NOT NULL DEFAULT 0, bypass INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE schedule_skips (scheduleId TEXT NOT NULL, at TEXT NOT NULL, text TEXT NOT NULL, times INTEGER NOT NULL DEFAULT 1, held INTEGER NOT NULL DEFAULT 0)`);
    },
  });
  const { dir } = await repo();
  const tickets = path.join(dir, 'tickets');
  fs.writeFileSync(tickets, 'none');
  const id = w.make({ cwd: dir, condition: { commits: false, checks: false, pulls: false, command: 'cat tickets' } });
  await until(() => w.row(id).checkedText);
  w.database.prepare('INSERT INTO schedule_skips (scheduleId, at, text, times, held) VALUES (?, ?, ?, 2, 1)').run(id, '2026-12-01T09:00:00.000Z', 'Waits for your yes');
  fs.writeFileSync(tickets, '12');
  w.clock.start();
  for (let minute = 0; minute < 3 && !w.seen.due.length; minute += 1) {
    w.tick(60000);
    await until(() => w.seen.due.length || w.row(id).checkedText !== 'first look, nothing to compare yet');
  }
  assert.deepEqual(w.seen.due, [id]);
  assert.match(w.row(id).checkedText, /^started/);
  assert.deepEqual(w.seen.errors, []);
  const [task] = projects.listSchedules();
  assert.deepEqual([task.skips.map(({ text, times }) => [text, times]), 'bypassAllowed' in task], [[['Waits for your yes', 2]], false], 'what was held stays told, as what happened');
});
