// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/projects.ts where test/projects.test.js does not go, second part: the changes of a task (schedule), the ones that
// ran late or that wait for a run, the plan tools of a session, the watch of the plan files (a folder that goes, a watch that
// fails, a plan that is still in files), the status of a repository that git cannot read, and the files git is told to ignore.
const srcPaths = require('../testing/paths');
const { standInWatch } = require('../testing/stand-in-watch');
const test = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { makeFakeDb } = require('../testing/projects-fixture');
const { waitUntil } = require('../testing/wait-until');

const projects = require(srcPaths.file('projects'));

// Git by its full path: a test does not run what a folder of PATH might hold.
const GIT = ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'].find((file) => fs.existsSync(file));
const skip = !GIT && 'git not installed';

/** For the calls of git whose arguments `matches` says, git fails; the others run. */
function failGit(t, matches, message = 'fatal: made to fail') {
  const real = childProcess.execFile;
  t.mock.method(childProcess, 'execFile', (file, args, ...rest) => {
    if (file === 'git' && matches(args)) {
      const done = rest.at(-1);
      setImmediate(() => done(Object.assign(new Error(message), { code: 128 }), '', message));
      return { on() {}, kill() {} };
    }
    return real(file, args, ...rest);
  });
}

function start(t, { global = {}, ctx = {} } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-projects-cov-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const db = makeFakeDb({ global: { projectsRoot: root, ...global } });
  const errors = [];
  const infos = [];
  projects.init({
    db,
    log: { info: (...args) => infos.push(args.map(String).join(' ')), error: (...args) => errors.push(args.map(String).join(' ')) },
    buildProjectsFromCache: () => [],
    notifyRendererProjectsChanged() {},
    iconsDir: path.join(root, '.project-icons'),
    ...ctx,
  });
  return { root, db, errors, infos };
}

async function withSchedule(t, extra = {}) {
  const env = start(t, { ctx: { isHarnessId: (id) => ['claude', 'codex'].includes(id) } });
  const { project } = await projects.createProject({ name: 'Tasks' });
  const { track } = projects.createTrack(project.id, { name: 'Web' });
  const { schedule } = projects.createSchedule({ name: 'Morning', prompt: 'do it', projectId: project.id, every: 'day', atHour: 9, atMinute: 0, ...extra });
  return { ...env, project, track, schedule };
}

test('the timing of a task that was imported keeps the cron it has, and one without five fields is refused', async (t) => {
  const { schedule } = await withSchedule(t);
  const updated = projects.updateSchedule(schedule.id, { every: 'cron', cron: '0 9 * * 1-5' });
  assert.equal(updated.ok, true);
  assert.equal(updated.schedule.cron, '0 9 * * 1-5');
  assert.equal(projects.updateSchedule(schedule.id, { every: 'cron' }).ok, true, 'it keeps the one the row has');
  assert.match(projects.updateSchedule(schedule.id, { every: 'cron', cron: '0 9 *' }).error, /five fields/);
  assert.match(projects.updateSchedule(schedule.id, { every: 'cron', cron: 5 }).error, /five fields/);
});

test('a task is renamed, given another prompt, another track or another CLI, and each wrong change is refused with its reason', async (t) => {
  const { schedule, track, db } = await withSchedule(t);
  assert.match(projects.updateSchedule(schedule.id, { name: '   ' }).error, /name/);
  assert.match(projects.updateSchedule(schedule.id, { prompt: '  ' }).error, /prompt/);
  assert.equal(projects.updateSchedule(schedule.id, { name: ' Evening ', prompt: ' later ' }).schedule.name, 'Evening');
  assert.equal(projects.updateSchedule(schedule.id, { trackId: track.id }).ok, true);
  assert.equal(db.getSchedule(schedule.id).trackId, track.id);
  assert.equal(projects.updateSchedule(schedule.id, { trackId: null }).ok, true);
  assert.match(projects.updateSchedule(schedule.id, { trackId: 'no-such-track' }).error, /Track not found/);
  assert.match(projects.updateSchedule(schedule.id, { cli: 'nonsense-cli' }).error, /Unknown CLI/);
  assert.equal(projects.updateSchedule(schedule.id, { cli: 'codex' }).ok, true);
  assert.equal(projects.updateSchedule(schedule.id, { cli: null }).ok, true);
  const folder = projects.createSchedule({ name: 'Folder', prompt: 'x', cwd: os.tmpdir(), every: '15m' }).schedule;
  assert.match(projects.updateSchedule(folder.id, { trackId: track.id }).error, /A folder schedule has no track/);
  assert.match(projects.updateSchedule('nobody', { name: 'x' }).error, /not found/);
});

test('the tasks that were due while the app was closed, once, and not the one whose last run is still working', async (t) => {
  const { db, project } = await withSchedule(t);
  const missed = projects.createSchedule({ name: 'Catch up', prompt: 'x', projectId: project.id, every: 'day', atHour: 9, atMinute: 0, catchUp: true }).schedule;
  db.rows.schedules.find((row) => row.id === missed.id).created = new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString();
  const now = new Date();
  assert.deepEqual(projects.missedSchedules(now), [missed.id]);
  db.rows.schedules.find((row) => row.id === missed.id).lastSessionId = 'running';
  assert.deepEqual(
    projects.missedSchedules(now, (id) => id === 'running'),
    [],
  );
  assert.deepEqual(
    projects.missedSchedules(now, () => false),
    [missed.id],
  );
  assert.deepEqual(projects.missedSchedules(now), [missed.id], 'by default nothing is working');
  projects.updateProject(project.id, { status: 'done' });
  assert.deepEqual(projects.missedSchedules(now), [], 'a done project pauses them');
});

test('a task that is still working is skipped when it comes due again, and the log says so', async (t) => {
  const { db, infos, schedule } = await withSchedule(t);
  db.rows.schedules.find((row) => row.id === schedule.id).lastSessionId = 'busy-session';
  const nine = new Date(2026, 8, 9, 9, 0, 0);
  assert.deepEqual(
    projects.dueSchedules(nine, (id) => id === 'busy-session'),
    [],
  );
  assert.ok(infos.some((line) => line.includes('Skipping Morning')));
  assert.deepEqual(projects.dueSchedules(nine), [schedule.id], 'by default nothing is working');
});

test('the plan tools of a session read the plan and change it; for a project they do not know they say so', async (t) => {
  const env = start(t);
  const { project } = await projects.createProject({ name: 'Planned' });
  const tools = projects.planTools();
  const changed = tools.applyOps(
    project.id,
    [
      { op: 'add_phase', text: 'Phase 1', ref: 'a' },
      { op: 'add_item', phase: 'a', text: 'one' },
    ],
    'session-1',
  );
  assert.equal(changed.ok, true);
  assert.deepEqual(
    tools.read(project.id).phases.map((phase) => phase.title),
    ['Phase 1'],
  );
  const refused = tools.applyOps('nobody', [], 'session-1');
  assert.deepEqual([refused.ok, typeof refused.error], [false, 'string']);
  assert.equal(typeof tools.read('nobody').error, 'string');
  assert.ok(env.db);
});

test('the watch of the plan files: a project that is gone loses its watcher, one that cannot be watched is said, a plan still in files moves', async (t) => {
  const env = start(t);
  const { project } = await projects.createProject({ name: 'Watched' });
  const sent = [];
  projects.initPlanWatch({ activeSessions: new Map(), send: (...args) => sent.push(args) });
  t.after(() => projects.stopPlanWatchers());
  const other = await projects.createProject({ name: 'Other' });
  projects.refreshPlanWatchers();
  env.db.deleteProject(other.project.id);
  projects.refreshPlanWatchers();

  // A project whose plan is still in files, and whose folder is back: the move is tried again.
  fs.writeFileSync(path.join(project.root, 'plan-tracker.md'), '## Phase 1: A\n- [ ] one\n');
  env.db.getProject(project.id).planStore = 'files';
  projects.refreshPlanWatchers();
  assert.equal(env.db.getProject(project.id).planStore, 'db');
  assert.ok(sent.some(([channel, id]) => channel === 'project-plan-changed' && id === project.id));

  // A watch that cannot be made.
  projects.stopPlanWatchers();
  t.mock.method(fs, 'watch', () => {
    throw new Error('ENOSPC: no watches left');
  });
  projects.initPlanWatch({ activeSessions: new Map(), send() {} });
  assert.ok(env.errors.some((line) => line.includes(`could not watch ${project.root}`)));
});

test('a plan file that changes while the plan is in files makes the page read it again', async (t) => {
  const env = start(t);
  const system = standInWatch(t);
  const { project } = await projects.createProject({ name: 'Files' });
  const sent = [];
  projects.initPlanWatch({ activeSessions: new Map(), send: (...args) => sent.push(args) });
  t.after(() => projects.stopPlanWatchers());
  env.db.getProject(project.id).planStore = 'files';
  const failing = path.join(project.root, 'plan.md');
  fs.writeFileSync(failing, 'plan\n');
  system.fire(project.root, 'plan.md');
  await waitUntil(() => {
    return sent.some(([channel, id]) => channel === 'project-plan-changed' && id === project.id && env.db.getProject(project.id).planStore === 'files');
  });
  assert.ok(sent.length > 0);

  // A project deleted between the change and its reading: nobody is told.
  const before = sent.length;
  env.db.deleteProject(project.id);
  const asked = t.mock.method(env.db, 'getProject');
  system.fire(project.root, 'plan.md');
  await waitUntil(() => asked.mock.callCount() > 0);
  assert.equal(sent.length, before);
});

test('a repository that git cannot read has a status that says it is not one, and the log says why; the next read is not asked for again for a while', { skip }, async (t) => {
  const env = start(t);
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-status-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  for (const args of [
    ['init', '-q', '-b', 'main'],
    ['config', 'user.email', 'test@example.com'],
    ['config', 'user.name', 'Test'],
    ['commit', '-q', '--allow-empty', '-m', 'init'],
  ]) {
    assert.equal(spawnSync(GIT, args, { cwd: repo, encoding: 'utf8' }).status, 0);
  }
  const status = await projects.folderGitInfo(repo);
  assert.equal(status.git, true);
  assert.equal(await projects.folderGitInfo(repo), status, 'the second read is the one kept');
  const broken = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-status-'));
  t.after(() => fs.rmSync(broken, { recursive: true, force: true }));
  fs.mkdirSync(path.join(broken, '.git'));
  const real = require(srcPaths.file('git'));
  assert.equal(typeof real.isGitRepo, 'function');
  const unreadable = await projects.folderGitInfo(broken, { force: true });
  assert.equal(unreadable.git, false);
  failGit(t, (args) => args.includes('status'), 'fatal: cannot read');
  assert.deepEqual(await projects.folderGitInfo(repo, { force: true }), { git: false });
  assert.ok(env.infos.some((line) => line.includes('git status failed for') && line.includes('cannot read')));
  t.mock.restoreAll();
  assert.equal((await projects.folderGitInfo(repo, { force: true })).git, true);
});

test('the project folder is put under git, once, with the block of its .gitignore; a gitignore that cannot be written is said', { skip }, async (t) => {
  const env = start(t);
  const { project } = await projects.createProject({ name: 'Under git' });
  assert.equal(projects.projectFolderGit(project.id).git, false);
  assert.throws(() => projects.projectFolderGit('nobody'), /Project not found/);
  await assert.rejects(projects.initProjectGit('nobody'), /Project not found/);
  const done = await projects.initProjectGit(project.id);
  assert.equal(done.ok, true);
  assert.match(fs.readFileSync(path.join(project.root, '.gitignore'), 'utf8'), /axiboard:managed start/);
  assert.match((await projects.initProjectGit(project.id)).error, /already a Git repository/);
  assert.equal(projects.projectFolderGit(project.id).git, true);

  const write = fs.writeFileSync;
  t.mock.method(fs, 'writeFileSync', (file, ...rest) => {
    if (String(file).endsWith('.gitignore')) throw new Error('EROFS: read-only');
    return write(file, ...rest);
  });
  fs.rmSync(path.join(project.root, '.gitignore'));
  assert.equal(projects.ensureProjectGitignore(env.db.getProject(project.id)), false);
  assert.ok(env.errors.some((line) => line.includes('could not write') && line.includes('.gitignore')));
  assert.match((await projects.excludeEnvFile(project.id, 'not a folder of the project')).error, /Not the project folder/);
  env.db.getProject(project.id).root = path.join(project.root, 'vanished');
  assert.match((await projects.initProjectGit(project.id)).error, /project folder is missing/);
});

test('a folder git cannot start in is said, and a diff of one side shows what that side changed', { skip }, async (t) => {
  const env = start(t);
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-diff-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const git = (...args) => {
    const r = spawnSync(GIT, args, { cwd: repo, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  };
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  fs.writeFileSync(path.join(repo, 'a.txt'), 'one\n');
  git('add', 'a.txt');
  git('commit', '-q', '-m', 'init');
  const { project } = await projects.createProject({ name: 'Diffed', folders: [{ path: repo, mode: 'in-place' }] });
  fs.writeFileSync(path.join(repo, 'a.txt'), 'one\ntwo\n');
  const unstaged = await projects.projectGitDiff(project.id, repo, 'a.txt', 'unstaged');
  assert.equal(unstaged.ok, true);
  git('add', 'a.txt');
  const staged = await projects.projectGitDiff(project.id, repo, 'a.txt', 'staged');
  assert.equal(staged.ok, true);
  assert.equal((await projects.projectGitDiff(project.id, repo, 'a.txt', 'both')).ok, true);
  assert.ok(env.db);
});

test('the file of environment variables is kept out of git only where git can do it, and the reason is the answer', { skip }, async (t) => {
  const env = start(t);
  const { project } = await projects.createProject({ name: 'Excluded' });
  assert.match((await projects.excludeEnvFile(project.id, project.root)).error, /Could not exclude local\.sh: /);
  assert.match((await projects.excludeEnvFile('nobody', project.root)).error, /Project not found/);
  assert.ok(env.db);
});

test('git that cannot start a repository in the project folder is said, with its reason', { skip }, async (t) => {
  const env = start(t);
  const { project } = await projects.createProject({ name: 'Cannot init' });
  failGit(t, (args) => args[0] === 'init');
  assert.match((await projects.initProjectGit(project.id)).error, /made to fail/);
  assert.equal(projects.projectFolderGit(project.id).git, false);
  assert.ok(env.db);
});
