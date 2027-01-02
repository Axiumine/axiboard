// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is done with a project: its menu and each thing in it, with dialogs answered from a script.
import { at } from './support/pick';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Project, ProjectPlan } from '@axiboard/shared/remote/dto';
import { chooseAccount } from '../../src/views/projects/account';
import { pickFolder } from '../../src/views/sessions/folder-picker';
import { chooseBranch, chooseCwd, removeIcon, removeProject, renameProject, snooze, toggleStar, wake } from '../../src/views/sessions/project-actions';
import { chooseIcon, exportPlan, initGit, MOST_PICTURE_BYTES } from '../../src/views/sessions/project-files';
import { runningWork, stopAll, toggleDone } from '../../src/views/sessions/project-flows';
import { projectMenuOf } from '../../src/views/sessions/project-menu';
import { attachFolder, foldersMenu, newTrack, tracksMenu } from '../../src/views/sessions/project-parts';
import { iconText, projectListRow, projectRows, type ProjectFacts } from '../../src/views/sessions/projects-model';
import { fakeDeps, fakeDialogs } from './support/fakes';
import { createFakeLink } from '../support/fake-link';

const NOW = Date.parse('2026-12-20T12:00:00Z');
const track = { id: 't1', name: 'API', status: 'active' as const, cwd: null, cli: null, sessions: [] };
const project: Project = {
  id: 'p1',
  name: 'My Web',
  root: '/r/web',
  status: 'active',
  snoozedUntil: null,
  defaultCwd: null,
  folders: [
    { path: '/code/app', mode: 'in-place' },
    { path: '/code/wt', mode: 'worktree', branch: 'web', sourcePath: '/code/api' },
  ],
  tracks: [track],
  schedules: [{ id: 's', name: 'Nightly', prompt: '', projectId: 'p1', trackId: 't1', cwd: null, every: 'day', atHour: 9, atMinute: 0, weekday: null, cron: null, cli: null, enabled: true, lastRunAt: null }],
  sessions: [{ sessionId: 'a', projectPath: '/r/web', name: 'Alpha' }],
};
const live = { a: { busy: true, attention: false, exited: false, starting: false } };
const ok = { ok: true };

test('projects are grouped, and each row has its picture as text and its numbers', () => {
  assert.equal(iconText({ icon: '1', name: 'x' }), '▣');
  assert.equal(iconText({ name: 'My Web app' }), 'MW');
  assert.equal(iconText({ name: 'web' }), 'WE');
  const facts: ProjectFacts = { live, notices: { ready: new Set(), attention: new Set() }, plans: {}, tasks: new Map([['p1', 2]]), now: NOW };
  const rows = projectRows([project, { ...project, id: 'p2', status: 'done' }, { ...project, id: 'p3', starred: true }, { ...project, id: 'p4', snoozedUntil: '2026-12-25T09:00:00Z', sessions: [] }], facts);
  assert.deepEqual(
    rows.map((row) => row.key),
    ['g:starred', 'p3', 'g:active', 'p1', 'g:snoozed', 'p4', 'g:done', 'p2'],
  );
  const active = projectListRow(at(rows, 3), facts);
  assert.equal(active.title, '[MW] My Web');
  assert.match(active.detail ?? '', /working · ⚙ 2 tasks running · Plan … · /);
  assert.match(projectListRow(at(rows, 3), { ...facts, tasks: new Map([['p1', 1]]) }).detail ?? '', /⚙ 1 task running/);
  assert.match(projectListRow(at(rows, 5), facts).detail ?? '', /wakes /);
  assert.equal(projectListRow(at(rows, 0), facts).title, 'Starred (1)');
});

test('name, star, snooze and wake', async () => {
  const deps = fakeDeps({ 'update-project': ok }, ['New name', 'x', null]);
  await renameProject(deps, project);
  await renameProject(deps, project);
  await renameProject(deps, project);
  await toggleStar(deps, project);
  await wake(deps, project);
  assert.equal(deps.link.callsOf('update-project').length, 4);
  const later = fakeDeps({ 'update-project': ok }, ['2026-12-21T09:00:00.000Z', null]);
  await snooze(later, project, new Date(NOW));
  await snooze(later, project);
  assert.deepEqual(later.link.callsOf('update-project'), [['p1', { snoozedUntil: '2026-12-21T09:00:00.000Z' }]]);
});

test('where sessions start, the account and the branch of the worktrees', async () => {
  const deps = fakeDeps({ 'update-project': ok, 'get-claude-accounts': { accounts: [{ id: 'w', label: 'Work', dir: '/w', signedIn: true }] } }, ['/code/app', '', null, 'w', '', null, 'own', 'shared', 'feat/x', 'shared', null, null]);
  await chooseCwd(deps, project);
  await chooseCwd(deps, project);
  await chooseCwd(deps, project);
  await chooseAccount(deps, project);
  await chooseAccount(deps, { ...project, claudeConfigDir: 'w' });
  await chooseAccount(deps, project);
  await chooseBranch(deps, project);
  await chooseBranch(deps, project);
  await chooseBranch(deps, { ...project, sharedBranch: false, slug: 'web' });
  await chooseBranch(deps, project);
  assert.deepEqual(
    deps.link.callsOf('update-project').map((params) => params[1]),
    [{ defaultCwd: '/code/app' }, { defaultCwd: null }, { claudeConfigDir: 'w' }, { claudeConfigDir: null }, { sharedBranch: false }, { sharedBranch: true, branchName: 'feat/x' }],
  );
});

test('a project is removed only once the word is typed; its icon after a yes', async () => {
  const deps = fakeDeps({ 'delete-project': ok, 'remove-project-icon': ok }, [null, 'remove', null, 'remove', 'nope', 'remove', 'delete', false, true]);
  for (let at = 0; at < 4; at += 1) await removeProject(deps, project);
  await removeIcon(deps, project);
  await removeIcon(deps, project);
  assert.equal(deps.link.callsOf('delete-project').length, 1);
  assert.equal(deps.link.callsOf('remove-project-icon').length, 1);
  assert.deepEqual(deps.dialogs.notices, ['Type delete to confirm']);
  assert.deepEqual(deps.navigation.opened, [{ viewId: 'sessions.projects', target: {} }]);
  const old = fakeDeps({ 'delete-project': { error: 'busy' } }, ['delete'], { missing: ['prepare-history-download'] });
  await removeProject(old, project);
  assert.deepEqual(old.dialogs.notices, ['busy']);
  assert.deepEqual(old.navigation.opened, []);
});

test('the history is downloaded instead of removing the project, for the period chosen', async () => {
  const settings = { index: true, cost: true, output: true, view: true, review: true, memory: false };
  const answers = { 'get-activity-settings': settings, 'prepare-history-download': { error: 'nothing to write' } };
  const deps = fakeDeps(answers, ['history', '\u0000done', 'month', 'history', null]);
  await removeProject(deps, project);
  await removeProject(deps, project);
  assert.equal(deps.link.callsOf('prepare-history-download').length, 1);
  assert.equal(deps.link.callsOf('delete-project').length, 0);
  assert.deepEqual(deps.dialogs.notices, ['nothing to write']);
});

test('a time of its own is picked for a snooze, and one that is not ahead is refused', async () => {
  const deps = fakeDeps({ 'update-project': ok }, ['pick', '2030-05-04 9:30', 'pick', '2001-01-01 10:00', 'pick', 'soon', 'pick', null]);
  for (let at = 0; at < 4; at += 1) await snooze(deps, project, new Date(NOW));
  assert.deepEqual(deps.link.callsOf('update-project'), [['p1', { snoozedUntil: new Date(2030, 4, 4, 9, 30).toISOString() }]]);
  assert.deepEqual(deps.dialogs.notices, ['Pick a time in the future.', 'Write the time as YYYY-MM-DD HH:MM.']);
});

const plan: ProjectPlan = {
  plan: { phases: [{ id: 'p', title: 'Phase', line: 0, headingDone: false, items: [{ id: 'i', line: 1, text: 'item', done: false }], ticked: 0, done: false }], done: 0, total: 1, next: null },
  todos: [{ id: 't', line: 0, text: 'todo', done: false }],
  planPath: '',
  trackerPath: '',
  todosPath: '',
  hasPlan: true,
  hasTracker: true,
  hasTodos: true,
};

test('a picture that cannot be read says why in words, a folder too', async (context) => {
  const folder = await mkdtemp(join(tmpdir(), 'axiboard-views-'));
  context.after(() => rm(folder, { recursive: true, force: true }));
  const named = join(folder, 'folder.png');
  const file = join(folder, 'file.png');
  await mkdir(named);
  await writeFile(file, 'png');
  // A file below a file is no file there either; a name too long for the disk is refused by it in its own way.
  const deps = fakeDeps({ 'import-project-icon': ok }, [join(folder, 'missing.png'), join(file, 'icon.png'), named, join(folder, `${'x'.repeat(300)}.png`)]);
  for (let at = 0; at < 4; at += 1) await chooseIcon(deps, project);
  assert.deepEqual(deps.dialogs.notices, ['There is no file there', 'There is no file there', 'That is a folder, not a picture', 'The file cannot be read']);
  assert.deepEqual(deps.link.callsOf('import-project-icon'), []);
});

test('an icon from a file, the plan exported and git initialized', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'axiboard-views-'));
  const picture = join(folder, 'icon.png');
  const empty = join(folder, 'empty.png');
  const huge = join(folder, 'huge.png');
  await writeFile(picture, 'png');
  await writeFile(empty, '');
  await writeFile(huge, Buffer.alloc(MOST_PICTURE_BYTES + 1));
  const deps = fakeDeps({ 'import-project-icon': ok }, [null, 'a.txt', empty, huge, join(folder, 'missing.png'), picture]);
  for (let at = 0; at < 6; at += 1) await chooseIcon(deps, project);
  assert.deepEqual(deps.link.callsOf('import-project-icon'), [['p1', 'icon.png', Buffer.from('png').toString('base64')]]);
  assert.ok(deps.dialogs.notices.includes('The file is empty'));
  assert.ok(deps.dialogs.notices.includes('The picture is larger than 1 MB, the most a server keeps'));
  const save = fakeDeps({ 'list-folders': { path: folder, parent: null, folders: [] }, 'get-project-plan': plan }, ['here', 'here', null]);
  await exportPlan(save, project);
  assert.match(await readFile(join(folder, 'plan-tracker.md'), 'utf8'), /## \[ \] Phase\n- \[ \] item/);
  assert.match(await readFile(join(folder, 'todos.md'), 'utf8'), /- \[ \] todo/);
  await exportPlan(save, project);
  await exportPlan(save, project);
  assert.ok(save.dialogs.notices.some((text) => text.includes('EEXIST')));
  const git = fakeDeps({ 'init-project-folder-git': ok });
  await initGit(git, project);
  await initGit(fakeDeps({ 'init-project-folder-git': { error: 'no git' } }), project);
  assert.deepEqual(git.dialogs.notices, ['Git was initialized in the project folder']);
  await rm(folder, { recursive: true, force: true });
});

const tasks = {
  tasks: [
    { label: 'dev', run: { running: true } },
    { label: 'off', run: null },
  ],
};

test('what runs is found and stopped after a yes', async () => {
  const answers = { 'list-project-tasks': (path: unknown) => (path === '/r/web' ? tasks : null), 'stop-session': ok, 'stop-task': ok };
  const deps = fakeDeps(answers, [false, true]);
  const running = await runningWork(deps, project, live);
  assert.equal(running.sessions.length, 1);
  assert.deepEqual(running.tasks, [{ projectPath: '/r/web', label: 'dev' }]);
  await stopAll(deps, project, live);
  await stopAll(deps, project, live);
  assert.equal(deps.link.callsOf('stop-session').length, 1);
  assert.equal(deps.link.callsOf('stop-task').length, 1);
  const idle = fakeDeps({ 'list-project-tasks': () => Promise.reject(new Error('x')) });
  await stopAll(idle, project, {});
  assert.match(idle.dialogs.notices[0] ?? '', /Nothing is running/);
  const many = fakeDeps(answers, [false]);
  await stopAll(many, { ...project, sessions: [...project.sessions, { sessionId: 'b', projectPath: '/x' }] }, { ...live, b: { ...live.a, busy: false } });
  assert.match(String(many.dialogs.asked[0]?.asked['text']), /2 sessions, 1 task, 1 working/);
});

test('marking done asks, stops and may delete the worktrees; reopening is one step', async () => {
  const answers = {
    'list-project-tasks': tasks,
    'stop-session': ok,
    'stop-task': ok,
    'update-project': ok,
    'get-project-git-status': { byPath: { '/code/wt': { git: true, dirty: true, branch: 'web' } } },
    'detach-project-folder': ok,
  };
  const reopened = fakeDeps(answers);
  await toggleDone(reopened, { ...project, status: 'done' }, {});
  assert.deepEqual(reopened.link.callsOf('update-project'), [['p1', { status: 'active' }]]);
  const keep = fakeDeps(answers, [true, 'keep']);
  await toggleDone(keep, project, live);
  assert.equal(keep.link.callsOf('detach-project-folder').length, 0);
  const remove = fakeDeps({ ...answers, 'detach-project-folder': { error: 'locked' } }, [true, 'delete']);
  await toggleDone(remove, project, live);
  assert.deepEqual(remove.link.callsOf('detach-project-folder'), [['p1', '/code/wt', { removeWorktree: true, force: true }]]);
  assert.match(remove.dialogs.notices[0] ?? '', /locked/);
  const dirty = fakeDeps({ ...answers, 'detach-project-folder': () => Promise.reject(new Error('boom')) }, [true, 'delete']);
  await toggleDone(dirty, project, live);
  const kept = fakeDeps({ ...answers, 'detach-project-folder': { error: 'dirty', dirty: true } }, [true, 'delete']);
  await toggleDone(kept, project, live);
  assert.match(kept.dialogs.notices[0] ?? '', /uncommitted changes/);
  for (const script of [[false], [true, null]]) {
    const left = fakeDeps(answers, script);
    await toggleDone(left, project, live);
    assert.equal(left.link.callsOf('update-project').length, 0);
  }
  const plain = fakeDeps({ 'list-project-tasks': { tasks: [] }, 'update-project': ok });
  await toggleDone(plain, { ...project, folders: [], schedules: [], sessions: [] }, {});
  assert.equal(plain.link.callsOf('update-project').length, 1);
  const clean = fakeDeps({ 'list-project-tasks': null, 'update-project': ok, 'get-project-git-status': () => Promise.reject(new Error('x')) }, [true]);
  await toggleDone(clean, { ...project, schedules: [] }, {});
  const refused = fakeDeps({ ...answers, 'update-project': { error: 'no' } }, [true, 'delete']);
  await toggleDone(refused, project, {});
  assert.equal(refused.link.callsOf('detach-project-folder').length, 0);
});

test('tracks: made, renamed, finished, moved, given a CLI and deleted', async () => {
  const answers = { 'create-track': ok, 'update-track': ok, 'delete-track': ok, 'get-harnesses': [{ id: 'claude', label: 'Claude', enabled: true }] };
  const run = async (script: unknown[], one: Project = project) => {
    const deps = fakeDeps(answers, script);
    await tracksMenu(deps, one);
    return deps;
  };
  const made = fakeDeps(answers, [' New ', '']);
  await newTrack(made, project);
  await newTrack(made, project);
  assert.deepEqual(made.link.callsOf('create-track'), [['p1', { name: 'New' }]]);
  assert.equal((await run(['t1', 'rename', 'Core'])).link.callsOf('update-track').length, 1);
  assert.equal((await run(['t1', 'rename', 'API'])).link.callsOf('update-track').length, 0);
  assert.equal((await run(['t1', 'done', false])).link.callsOf('update-track').length, 0);
  assert.equal((await run(['t1', 'done', true])).link.callsOf('update-track').length, 1);
  const reopen = await run(['t1', 'done'], { ...project, tracks: [{ ...track, status: 'done' }] });
  assert.deepEqual(reopen.link.callsOf('update-track'), [['t1', { status: 'active' }]]);
  assert.equal((await run(['t1', 'cwd', '/code/app'])).link.callsOf('update-track').length, 1);
  assert.equal((await run(['t1', 'cwd', null])).link.callsOf('update-track').length, 0);
  assert.equal((await run(['t1', 'cli', ''])).link.callsOf('update-track').length, 1);
  assert.equal((await run(['t1', 'cli', null])).link.callsOf('update-track').length, 0);
  assert.deepEqual((await run(['t1', 'delete', 'archive'])).link.callsOf('delete-track'), [['t1', { archiveSessions: true }]]);
  assert.equal((await run(['t1', 'delete', null])).link.callsOf('delete-track').length, 0);
  // The first choice deletes nothing, so a second Enter does not either.
  const cancelled = await run(['t1', 'delete', 'cancel']);
  assert.equal(cancelled.link.callsOf('delete-track').length, 0);
  assert.equal(cancelled.dialogs.offered()[0], 'cancel');
  assert.equal((await run(['zz'])).link.calls.length, 0);
});

test('folders are walked, attached and detached', async () => {
  const listing = { path: '/code', parent: '/', folders: [{ name: 'app', path: '/code/app' }] };
  const link = createFakeLink({ 'list-folders': listing, 'create-folder': { path: '/code/new' } });
  assert.equal(await pickFolder(link, fakeDialogs('up', 'd:/code/app', 'make', 'new', 'make', '', 'here'), '/code/x'), '/code');
  assert.equal(await pickFolder(link, fakeDialogs()), null);
  const failing = createFakeLink({});
  const dialogs = fakeDialogs();
  assert.equal(await pickFolder(failing, dialogs), null);
  assert.equal(dialogs.notices.length, 1);
  const unmade = fakeDialogs('make', 'x', 'here');
  assert.equal(await pickFolder(createFakeLink({ 'list-folders': { ...listing, parent: null }, 'create-folder': { error: 'exists' } }), unmade), '/code');
  assert.deepEqual(unmade.notices, ['exists']);
  const denied = fakeDialogs('here');
  assert.equal(await pickFolder(createFakeLink({ 'list-folders': { error: 'denied' } }), denied), null);
  assert.deepEqual(denied.notices, ['denied']);
  const attach = fakeDeps({ 'list-folders': listing, 'attach-project-folder': ok }, ['here', 'in-place', 'here', 'worktree', 'feat', 'here', 'worktree', '', null, 'here', null, 'here', 'worktree', null]);
  // Each worktree names its own branch here, so one is asked.
  for (let at = 0; at < 6; at += 1) await attachFolder(attach, { ...project, sharedBranch: false });
  assert.deepEqual(
    attach.link.callsOf('attach-project-folder').map((params) => params[1]),
    [{ path: '/code' }, { path: '/code', mode: 'worktree', branch: 'feat' }, { path: '/code', mode: 'worktree' }],
  );
  // Where they share one, none is asked.
  const shared = fakeDeps({ 'list-folders': listing, 'attach-project-folder': ok }, ['here', 'worktree']);
  await attachFolder(shared, project);
  assert.deepEqual(
    shared.link.callsOf('attach-project-folder').map((params) => params[1]),
    [{ path: '/code', mode: 'worktree' }],
  );
});

test('a worktree that is there although its hook failed is attached, and that is said', async () => {
  const listing = { path: '/code', parent: '/', folders: [] };
  const deps = fakeDeps({ 'list-folders': listing, 'attach-project-folder': { ok: true, warning: 'The worktree is there, but a hook of it failed: \u001b[31mno' } }, ['here', 'worktree']);
  await attachFolder(deps, project);
  assert.deepEqual(deps.dialogs.notices, ['The worktree is there, but a hook of it failed: no']);
});

test('a folder is detached, and a dirty worktree is asked about again', async () => {
  const run = async (script: unknown[], result: unknown = {}) => {
    const deps = fakeDeps({ 'get-project-git-status': { byPath: {} }, 'detach-project-folder': (_p: unknown, _f: unknown, options: { force?: boolean }) => (options.force ? {} : result) }, script);
    await foldersMenu(deps, project);
    return deps;
  };
  assert.deepEqual((await run(['/code/app', 'detach'])).link.callsOf('detach-project-folder'), [['p1', '/code/app', {}]]);
  assert.deepEqual((await run(['/code/wt', 'delete'])).link.callsOf('detach-project-folder'), [['p1', '/code/wt', { removeWorktree: true }]]);
  assert.equal((await run(['/code/wt', 'delete', true], { dirty: true, error: 'x' })).link.callsOf('detach-project-folder').length, 2);
  assert.equal((await run(['/code/wt', 'delete', false], { dirty: true })).link.callsOf('detach-project-folder').length, 1);
  assert.deepEqual((await run(['/code/app', 'detach'], { error: 'in use' })).dialogs.notices, ['in use']);
  assert.equal((await run(['zz'])).link.callsOf('detach-project-folder').length, 0);
  assert.equal((await run(['/code/app', null])).link.callsOf('detach-project-folder').length, 0);
  const broken = fakeDeps({ 'get-project-git-status': () => Promise.reject(new Error('x')) });
  await foldersMenu(broken, project);
});

test('the menu of a project offers what it can, and its items go where they say', async () => {
  const facts = { live, notices: { ready: new Set<string>(), attention: new Set<string>() }, git: false, now: NOW };
  const deps = fakeDeps();
  const ids = projectMenuOf(deps, { ...project, icon: '1' }, facts).map((item) => item.id);
  for (const id of ['sessions', 'plan', 'todos', 'new-session', 'squad', 'note', 'brief', 'tasks', 'tracks', 'folders', 'account', 'folder-settings', 'icon', 'remove-icon', 'snooze', 'git', 'done', 'remove']) assert.ok(ids.includes(id), id);
  const snoozed = projectMenuOf(deps, { ...project, snoozedUntil: '2027-01-01T00:00:00Z' }, { ...facts, git: true }).map((item) => item.id);
  assert.ok(snoozed.includes('wake') && snoozed.includes('snooze') && !snoozed.includes('git'));
  const again = projectMenuOf(deps, { ...project, snoozedUntil: '2027-01-01T00:00:00Z' }, facts).filter((item) => item.id === 'wake' || item.id === 'snooze');
  assert.match(again.map((item) => item.title).join(' | '), /^Wake now \(wakes .+\) \| Snooze again…$/);
  // A notice alone says that a session waits: the project is not to be hidden.
  const noticed = projectMenuOf(deps, project, { ...facts, notices: { ready: new Set<string>(), attention: new Set(['a']) } });
  assert.equal(noticed.find((item) => item.id === 'snooze')?.title, 'Snooze (needs input)');
  const done = projectMenuOf(deps, { ...project, status: 'done', tracks: [], folders: [] }, facts).map((item) => item.id);
  assert.ok(!done.includes('snooze') && !done.includes('tracks') && !done.includes('folders'));
  const old = fakeDeps({}, [], { missing: ['start-squad', 'list-project-tasks', 'get-claude-accounts', 'set-folder-settings', 'import-project-icon', 'remove-project-icon', 'init-project-folder-git', 'save-project-brief', 'get-agent-landing-settings'] });
  assert.ok(!projectMenuOf(old, { ...project, icon: '1' }, facts).some((item) => ['squad', 'tasks', 'account', 'folder-settings', 'icon', 'remove-icon', 'git', 'brief'].includes(item.id)));
  for (const item of projectMenuOf(deps, project, facts).filter((one) => ['sessions', 'plan', 'todos', 'new-session', 'squad', 'note', 'tasks', 'folder-settings'].includes(one.id))) item.run();
  assert.deepEqual(
    deps.navigation.opened.map((one) => one.viewId),
    ['sessions.project', 'plan.plan', 'plan.todos', 'sessions.new', 'sessions.squad', 'sessions.note', 'tasks.list', 'settings.folder'],
  );
  const asking = { ...facts, live: { a: { busy: false, attention: true, exited: false, starting: false } } };
  const items = projectMenuOf(deps, project, asking);
  assert.equal(items.find((one) => one.id === 'snooze')?.title, 'Snooze (needs input)');
  for (const item of items.filter((one) => ['snooze', 'overview', 'settings'].includes(one.id))) item.run();
  assert.match(deps.dialogs.notices.at(-1) ?? '', /waits for your input/);
  assert.deepEqual(
    deps.navigation.opened.slice(-2).map((one) => one.viewId),
    ['overview.main', 'projects.settings'],
  );
  const rest = fakeDeps({ 'update-project': ok, 'list-project-tasks': null, 'get-claude-accounts': { accounts: [] }, 'list-folders': { path: '/x', parent: null, folders: [] }, 'get-project-git-status': null, 'init-project-folder-git': ok, 'get-harnesses': [] });
  for (const item of projectMenuOf(rest, { ...project, icon: '1' }, facts)) await item.run();
  assert.ok(rest.link.callsOf('update-project').length >= 1);
});
