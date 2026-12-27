// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/projects.ts, fifth part: the tasks (schedules) that are refused, paused, imported or run late, the sessions in the
// tree of projects, and the plan: what its calls say for a project that is not there, for a line that is not a checkbox and for a
// text that is refused, and the move of a plan out of its files.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeFakeDb } = require('../testing/projects-fixture');

const projects = require(srcPaths.file('projects'));

function start(t, { edit, ctx = {}, cache } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-projects-cov-e-'));
  t.after(() => {
    projects.stopPlanWatchers();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const db = makeFakeDb({ global: { projectsRoot: root } });
  if (edit) edit(db);
  const errors = [];
  const infos = [];
  const state = { folders: cache ?? [] };
  projects.init({
    db,
    log: { info: (...args) => infos.push(args.map(String).join(' ')), error: (...args) => errors.push(args.map(String).join(' ')) },
    buildProjectsFromCache: () => state.folders,
    notifyRendererProjectsChanged() {},
    iconsDir: path.join(root, '.project-icons'),
    isHarnessId: (id) => id === 'claude',
    plansDir: path.join(root, 'plans'),
    ...ctx,
  });
  return { root, db, errors, infos, state };
}

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-projects-cov-e-dir-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const scheduled = (extra) => ({ name: 'Task', prompt: 'do it', every: 'hour', ...extra });

test('a task is refused for a timing, a CLI or a config that is wrong, and keeps the file it was imported from', async (t) => {
  const { db } = start(t);
  const { project } = await projects.createProject({ name: 'Timed' });
  const of = (extra) => scheduled({ projectId: project.id, ...extra });
  assert.deepEqual(projects.createSchedule(null), { error: 'Give the task a name' });
  assert.match(projects.createSchedule(of({ atMinute: 99 })).error, /atMinute must be between 0 and 59/);
  assert.match(projects.createSchedule(of({ every: 'day', atHour: 99 })).error, /atHour must be between 0 and 23/);
  assert.match(projects.createSchedule(of({ every: 'week', weekday: 9 })).error, /weekday must be between 0 and 6/);
  assert.match(projects.createSchedule(of({ cli: 'nonsense' })).error, /Unknown CLI: nonsense/);
  assert.match(projects.createSchedule(of({ sessionConfig: { codex: { codexModel: 'x' } } })).error, /Unknown CLI: codex/);
  assert.equal(typeof projects.createSchedule(of({ sessionConfig: 5 })).error, 'string');
  const { schedule } = projects.createSchedule(of({ every: 'week', atHour: 8, atMinute: 15, weekday: 3, sourceFile: 'schedule-x.md' }));
  assert.equal(db.getSchedule(schedule.id).sourceFile, 'schedule-x.md');
  assert.equal(projects.updateSchedule(schedule.id, { atHour: 7 }).schedule.atHour, 7, 'the timing it has stays but for what is changed');
  assert.deepEqual(projects.updateSchedule(schedule.id, { every: 'day' }).schedule.atHour, 7);
  assert.equal(projects.updateSchedule(schedule.id, { catchUp: true }).schedule.catchUp, true);
  assert.match(projects.updateSchedule(schedule.id, { atMinute: 99 }).error, /atMinute/);
});

test('a task is paused when its project is gone, runs for a folder, and is launched only where its folder is', async (t) => {
  const { db } = start(t);
  const folder = tempDir(t);
  const { schedule } = projects.createSchedule(scheduled({ cwd: folder }));
  const noon = new Date(2026, 8, 9, 12, 0, 0);
  assert.deepEqual(projects.dueSchedules(noon), [schedule.id]);
  db.rows.schedules.push({ id: 'orphan', name: 'Orphan', projectId: 'gone', trackId: null, every: 'hour', atMinute: 0, enabled: 1, catchUp: 0, sessionConfig: {} });
  assert.deepEqual(projects.dueSchedules(noon), [schedule.id], 'the one of a project that is gone is paused');
  assert.deepEqual(projects.resolveScheduleLaunch('orphan'), { error: 'Project not found' });
  assert.equal(projects.resolveScheduleLaunch(schedule.id).target.projectPath, folder);
  fs.rmSync(folder, { recursive: true });
  assert.match(projects.resolveScheduleLaunch(schedule.id).error, /^Not a directory/);
  assert.deepEqual(projects.resolveScheduleContext({ id: 'x', cwd: 'relative' }), { error: 'A folder schedule needs a folder' });
  assert.deepEqual(projects.resolveScheduleContext({ id: 'x', cwd: null }), { error: 'A folder schedule needs a folder' });
});

test("a task of another project's track is refused, and a run is recorded only for a task that is there", async (t) => {
  start(t);
  const one = (await projects.createProject({ name: 'One' })).project;
  const two = (await projects.createProject({ name: 'Two' })).project;
  const { track } = projects.createTrack(two.id, { name: 'Other' });
  assert.deepEqual(projects.resolveScheduleContext({ id: 'x', projectId: one.id, trackId: track.id }), { error: 'Track not found in that project' });
  assert.deepEqual(projects.resolveScheduleContext({ id: 'x', projectId: 'gone' }), { error: 'Project not found' });
  assert.equal(projects.recordScheduleRun(null, 's'), false);
  assert.equal(projects.recordScheduleRun('nobody', 's'), false);
  assert.equal(projects.assignSession('', one.id).error, 'Session id is required');
  assert.equal(projects.projectForCwd(null), null);
  assert.equal(projects.projectForCwd(''), null);
});

test('the old schedule files are imported once, hourly or weekly or as they are, and nothing scanned is nothing imported', (t) => {
  const { db } = start(t);
  const dir = tempDir(t);
  assert.equal(projects.importLegacySchedules(null), 0);
  const scanned = [
    { filePath: '/x/schedule-hourly.md', projectPath: dir, cron: '0 * * * *' },
    { filePath: '/x/schedule-weekly.md', projectPath: dir, cron: '30 9 * * 1', name: 'Weekly' },
    { filePath: '/x/schedule-odd.md', projectPath: dir, cron: '1,2 3 4 5 6' },
    { filePath: '/x/schedule-often.md', projectPath: dir, cron: '*/15 * * * *' },
  ];
  assert.equal(projects.importLegacySchedules(scanned), 4);
  const [hourly, weekly, odd, often] = db.rows.schedules;
  assert.deepEqual([often.every, often.atHour, often.atMinute, often.weekday], ['15m', null, null, null]);
  assert.deepEqual([hourly.every, hourly.atHour, hourly.weekday], ['hour', null, null]);
  assert.deepEqual([weekly.every, weekly.atHour, weekly.weekday, weekly.name], ['week', 9, 1, 'Weekly']);
  assert.deepEqual([odd.every, odd.cron], ['cron', '1,2 3 4 5 6']);
});

test('the tree of projects puts the sessions where they belong, the newest first, and sorts the projects by what was last done in them', async (t) => {
  const cache = [
    {
      sessions: [
        { id: 's1', projectPath: '/nowhere', modified: '2026-01-01T00:00:00Z' },
        { id: 's2', modified: '2026-01-01T00:00:00Z' },
      ],
    },
    { id: 'no-sessions' },
  ];
  const env = start(t, { cache: [] });
  assert.deepEqual(projects.buildProjectTree(), { projects: [] }, 'no project, no tree');
  const busy = (await projects.createProject({ name: 'Busy' })).project;
  const quiet = (await projects.createProject({ name: 'Quiet' })).project;
  const done = (await projects.createProject({ name: 'Done' })).project;
  const finished = (await projects.createProject({ name: 'Finished' })).project;
  projects.updateProject(done.id, { status: 'done' });
  projects.updateProject(finished.id, { status: 'done' });
  const { track } = projects.createTrack(busy.id, { name: 'Web' });
  const filed = (id, modified, extra = {}) => ({ id, projectId: busy.id, modified, ...extra });
  env.state.folders = [...cache, { sessions: [filed('a', '2026-03-01T00:00:00Z'), filed('b', '2026-04-01T00:00:00Z', { trackId: track.id }), filed('c', undefined), filed('d', '2026-02-01T00:00:00Z'), filed('e', undefined)] }];
  const tree = projects.buildProjectTree().projects;
  const by = (name) => tree.find((project) => project.name === name);
  assert.deepEqual(
    by('Busy')
      .sessions.map((session) => session.id)
      .slice(0, 2),
    ['a', 'd'],
    'the newest first, the ones with no date last',
  );
  assert.equal(by('Busy').lastActivity, '2026-04-01T00:00:00Z');
  assert.equal(by('Busy').sessionCount, 5);
  assert.deepEqual(
    tree.slice(0, 2).map((project) => project.name),
    ['Quiet', 'Busy'],
    'an active project by its last activity, else by its change: the newest first',
  );
  assert.deepEqual(
    tree.map((project) => project.status),
    ['active', 'active', 'done', 'done'],
  );
  assert.ok(quiet);
  env.state.folders = null;
  assert.equal(projects.buildProjectTree().projects.length, 4);
});
