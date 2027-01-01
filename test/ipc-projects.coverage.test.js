// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// ipc/projects.ts: the project and track handlers: adding, hiding and creating a project, its icon and folders, a
// session's place, deleting a track, and the project lists.
const srcPaths = require('../testing/paths');
const { fakeIpc, wrappers } = require('../testing/fake-ipc');
const { test, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const projectsIpc = require(srcPaths.file('ipc/projects'));

let dir;
beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ipc-projects-')));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

/** register() with fakes; `over` replaces any dependency, `settings` is what getSetting answers. */
function world(over = {}, settings = {}) {
  const ipc = fakeIpc();
  const log = { calls: [], errors: [], settings: { ...settings }, reads: [], writes: [] };
  const note =
    (name, answer) =>
    (...args) => {
      log.calls.push([name, ...args]);
      return typeof answer === 'function' ? answer(...args) : answer;
    };
  const record = (names) => Object.fromEntries(names.map((name) => [name, note(name, { from: name })]));
  const ctx = {
    activeSessions: new Map(),
    BrowserWindow: { fromWebContents: () => null },
    buildProjectsFromCache: note('buildProjectsFromCache', ['built']),
    console: { error: (message) => log.errors.push(message) },
    dbModule: {
      getProject: note('getProject', { root: '/proj/root' }),
      getTrack: note('getTrack', { projectId: 'p1', name: 'Track' }),
      setSessionAssignment: note('setSessionAssignment'),
      withImmediateTransaction: (fn) => {
        log.inside = true;
        try {
          return fn();
        } finally {
          log.inside = false;
        }
      },
    },
    deleteCachedFolder: note('deleteCachedFolder'),
    deleteSearchFolder: note('deleteSearchFolder'),
    deleteSetting: note('deleteSetting'),
    dialog: {
      showOpenDialog: async (win, options) => {
        log.calls.push(['showOpenDialog', win, options]);
        return log.picked ?? { canceled: false, filePaths: ['/a', '/b'] };
      },
    },
    encodeProjectPath: (p) => p.replace(/[/\\]/g, '-'),
    fs,
    getSetting: (key) => {
      if (key === 'global') {
        log.reads.push(log.inside === true);
      }
      return log.settings[key];
    },
    guarded: wrappers.guarded,
    hasPendingLaunches: () => log.pending ?? false,
    isCachePopulated: () => log.populated ?? true,
    isSearchIndexPopulated: () => log.indexed ?? true,
    LAST_ADDED_FOLDER_KEY: 'lastAdded',
    log: { error: (...args) => log.errors.push(args[0]) },
    mainWindow: { id: 'main-window' },
    notifyRendererProjectsChanged: note('notify'),
    opencodeTools: { settingsChanged: note('opencodeSettingsChanged') },
    path,
    pickerStartFolder: note('pickerStartFolder', (folders) => `start of ${folders.join(',')}`),
    populateCacheViaWorker: note('populateCacheViaWorker'),
    projectFolderPaths: note('projectFolderPaths', ['/f1', '/f2']),
    projects: {
      ...record(['updateProject', 'setStarredOrder', 'setProjectIcon', 'projectIcon', 'deleteProject', 'detachFolder', 'createTrack', 'updateTrack', 'projectsRoot', 'buildProjectTree']),
      createProject: note('createProject', async (spec) => ({ project: spec.noId ? undefined : { id: 'p9' } })),
      attachFolder: note('attachFolder', async (id, spec) => (spec.fail ? { error: 'no' } : { ok: true })),
      assignSession: note('assignSession', (sessionId, projectId, trackId) => (sessionId === 'bad' ? { error: 'unknown session' } : { ok: true, projectId, trackId })),
      deleteTrack: note('deleteTrack', (id, options) => (id === 't-fail' ? { error: 'cannot' } : { sessionIds: ['s-listed'], archived: options.archiveSessions })),
    },
    PROJECTS_DIR: path.join(dir, 'projects'),
    reconcileCacheFromFilesystem: note('reconcile'),
    refreshFolder: note('refreshFolder'),
    renderProjectIcon: note('renderProjectIcon', async (name) => (name === 'bad.png' ? { error: 'not an image' } : { png: 'PNG' })),
    sessionIndexer: { initialComplete: true },
    setSetting: (key, value) => {
      if (key === 'global') {
        log.writes.push(log.inside === true);
      }
      log.settings[key] = value;
      log.calls.push(['setSetting', key, value]);
    },
    sweepPendingLaunches: note('sweepPendingLaunches'),
    trustFolders: note('trustFolders'),
    trustingNewFolders: (fn) => fn,
    ...over,
  };
  projectsIpc.register(ipc.ipcMain, ctx);
  const called = (name) => log.calls.filter((c) => c[0] === name);
  return { ipc, ctx, log, called };
}

test('the folder picker is over the window that asked, starts where the project was last, and answers null when cancelled', async () => {
  const sender = { id: 'sender-window' };
  const w = world({ BrowserWindow: { fromWebContents: () => sender } }, { lastAdded: '/last' });
  assert.equal(await w.ipc.invoke('browse-folder', '/mine'), '/a');
  const [, win, options] = w.called('showOpenDialog')[0];
  assert.equal(win, sender);
  assert.equal(options.defaultPath, 'start of /mine,/last');
  assert.deepEqual(options.properties, ['openDirectory', 'createDirectory']);
  assert.equal(options.title, 'Select Project Folder');
  assert.deepEqual(await w.ipc.invoke('browse-folders', undefined), ['/a', '/b']);
  const several = w.called('showOpenDialog')[1][2];
  assert.deepEqual(several.properties, ['openDirectory', 'createDirectory', 'multiSelections']);
  assert.equal(several.title, 'Select Project Folders');
  w.log.picked = { canceled: true, filePaths: ['/x'] };
  assert.equal(await w.ipc.invoke('browse-folder'), null);
  assert.equal(await w.ipc.invoke('browse-folders'), null);
  w.log.picked = { canceled: false, filePaths: [] };
  assert.equal(await w.ipc.invoke('browse-folder'), null);
  assert.equal(
    await world()
      .ipc.invoke('browse-folder')
      .then(() => 'ok'),
    'ok',
    'with no window of the sender, the main window is used',
  );
});

test('a project is added: its folder and a seed transcript are made, the folder indexed, and the folder remembered', async () => {
  const project = path.join(dir, 'my-project');
  fs.mkdirSync(project);
  const w = world();
  const added = await w.ipc.invoke('add-project', project);
  const folder = project.replace(/[/\\]/g, '-');
  assert.deepEqual(added, { ok: true, folder, projectPath: project });
  const files = fs.readdirSync(path.join(dir, 'projects', folder));
  assert.equal(files.length, 1);
  const seed = JSON.parse(fs.readFileSync(path.join(dir, 'projects', folder, files[0]), 'utf8'));
  assert.equal(seed.cwd, project);
  assert.equal(seed.message.content, 'New project');
  assert.deepEqual(w.called('refreshFolder'), [['refreshFolder', folder]]);
  assert.equal(w.called('notify').length, 1);
  assert.deepEqual(w.called('setSetting'), [['setSetting', 'lastAdded', project]]);
  // Again: the folder exists and has its transcript, so nothing is seeded twice.
  await w.ipc.invoke('add-project', project);
  assert.equal(fs.readdirSync(path.join(dir, 'projects', folder)).length, 1);
});

test('a project that was hidden is shown again when it is added; a file or a missing path is refused', async () => {
  const project = path.join(dir, 'hidden-one');
  fs.mkdirSync(project);
  fs.mkdirSync(path.join(dir, 'projects', project.replace(/[/\\]/g, '-')), { recursive: true });
  const w = world({}, { global: { hiddenProjects: [project, '/other'], hiddenProjectTimestamps: { [project]: 1, '/other': 2 } } });
  await w.ipc.invoke('add-project', project);
  assert.deepEqual(w.log.settings.global, { hiddenProjects: ['/other'], hiddenProjectTimestamps: { '/other': 2 } });
  const bare = world({}, { global: { hiddenProjects: [project] } });
  await bare.ipc.invoke('add-project', project);
  assert.deepEqual(bare.log.settings.global.hiddenProjects, []);
  // A damaged setting with something else where the times are: the project is shown, and that stays as it is.
  const damaged = world({}, { global: { hiddenProjects: [project], hiddenProjectTimestamps: 1 } });
  await damaged.ipc.invoke('add-project', project);
  assert.deepEqual(damaged.log.settings.global, { hiddenProjects: [], hiddenProjectTimestamps: 1 });
  const file = path.join(dir, 'a-file');
  fs.writeFileSync(file, 'x');
  assert.deepEqual(await w.ipc.invoke('add-project', file), { error: 'Path is not a directory' });
  assert.match((await w.ipc.invoke('add-project', path.join(dir, 'missing'))).error, /ENOENT/);
});

test('the hidden projects are read and written in one transaction, so what the indexing worker saves meanwhile is not lost', async () => {
  const project = path.join(dir, 'hidden-two');
  fs.mkdirSync(path.join(dir, 'projects', project.replace(/[/\\]/g, '-')), { recursive: true });
  fs.mkdirSync(project);
  const adding = world({}, { global: { hiddenProjects: [project] } });
  await adding.ipc.invoke('add-project', project);
  assert.deepEqual([adding.log.reads, adding.log.writes], [[true], [true]]);
  const removing = world({}, { global: { hiddenProjects: [] } });
  removing.ipc.invoke('remove-project', '/my/project');
  assert.deepEqual([removing.log.reads, removing.log.writes], [[true], [true]]);
});

test('removing a project hides it, drops its cache and search entries and its settings; a failure answers the error', () => {
  const w = world({}, { global: { hiddenProjects: ['/old'], hiddenProjectTimestamps: { '/old': 1 } } });
  assert.deepEqual(w.ipc.invoke('remove-project', '/my/project'), { ok: true });
  assert.deepEqual(w.log.settings.global.hiddenProjects, ['/old', '/my/project']);
  assert.deepEqual(Object.keys(w.log.settings.global.hiddenProjectTimestamps), ['/old', '/my/project']);
  assert.deepEqual([w.called('deleteCachedFolder'), w.called('deleteSearchFolder')], [[['deleteCachedFolder', '-my-project']], [['deleteSearchFolder', '-my-project']]]);
  assert.deepEqual(w.called('deleteSetting'), [['deleteSetting', 'project:/my/project']]);
  assert.equal(w.called('opencodeSettingsChanged').length, 1);
  w.ipc.invoke('remove-project', '/my/project');
  assert.deepEqual(w.log.settings.global.hiddenProjects, ['/old', '/my/project'], 'hidden once');
  const fresh = world();
  assert.deepEqual(fresh.ipc.invoke('remove-project', '/p'), { ok: true });
  assert.deepEqual(fresh.log.settings.global.hiddenProjects, ['/p']);
  const failing = world({
    deleteCachedFolder: () => {
      throw new Error('locked');
    },
  });
  assert.deepEqual(failing.ipc.invoke('remove-project', '/p'), { error: 'locked' });
});

test('the project tree is empty while the first index fills the cache and the search index', async () => {
  const filling = { initialComplete: false };
  assert.deepEqual(await world({ sessionIndexer: filling, isCachePopulated: () => false }).ipc.invoke('get-project-tree', true), { projects: [] });
  assert.deepEqual(await world({ sessionIndexer: filling, isSearchIndexPopulated: () => false }).ipc.invoke('get-project-tree', true), { projects: [] });
  // A new install: the first index found no session, and a project made before any is filed all the same.
  const fresh = world({ isCachePopulated: () => false, isSearchIndexPopulated: () => false });
  assert.deepEqual(await fresh.ipc.invoke('get-project-tree', false), { from: 'buildProjectTree' });
  const w = world();
  assert.deepEqual(await w.ipc.invoke('get-project-tree', 1), { from: 'buildProjectTree' });
  assert.deepEqual(w.called('buildProjectTree'), [['buildProjectTree', true]]);
});

test('a project made trusts its folders and remembers the last one added; a spec with no folder remembers nothing', async () => {
  const w = world();
  await w.ipc.invoke('create-project', { name: 'Shop', folders: [{ path: '/a' }, { path: '/b' }] });
  assert.deepEqual(w.called('trustFolders'), [['trustFolders', ['/proj/root', '/f1', '/f2']]]);
  assert.deepEqual(w.called('setSetting'), [['setSetting', 'lastAdded', '/b']]);
  await w.ipc.invoke('create-project', { name: 'Bare' });
  await w.ipc.invoke('create-project', { name: 'Empty', folders: [] });
  await w.ipc.invoke('create-project', { name: 'Pathless', folders: [{}] });
  assert.equal(w.called('setSetting').length, 1);
  const rootless = world({ dbModule: { getProject: () => null } });
  await rootless.ipc.invoke('create-project', { name: 'Gone' });
  assert.deepEqual(rootless.called('trustFolders'), [['trustFolders', [undefined, '/f1', '/f2']]]);
  const noId = world();
  await noId.ipc.invoke('create-project', { noId: true });
  assert.deepEqual(noId.called('trustFolders'), []);
  const unset = world({ projects: { createProject: async (spec) => ({ error: 'no name', spec }) } });
  assert.deepEqual(await unset.ipc.invoke('create-project', undefined), { error: 'no name', spec: {} }, 'no spec is an empty one');
});

test('the project handlers that pass on to projects.ts default their patch to {}', async () => {
  const w = world();
  assert.deepEqual(await w.ipc.invoke('update-project', 'p1', { a: 1 }), { from: 'updateProject' });
  await w.ipc.invoke('update-project', 'p1');
  await w.ipc.invoke('set-starred-order', ['p2', 'p1']);
  await w.ipc.invoke('set-project-icon', 'p1', 'png');
  await w.ipc.invoke('get-project-icon', 'p1');
  await w.ipc.invoke('delete-project', 'p1');
  await w.ipc.invoke('detach-project-folder', 'p1', '/f', { keep: true });
  await w.ipc.invoke('detach-project-folder', 'p1', '/f');
  await w.ipc.invoke('create-track', 'p1', { name: 'T' });
  await w.ipc.invoke('create-track', 'p1');
  await w.ipc.invoke('update-track', 't1', { name: 'U' });
  await w.ipc.invoke('update-track', 't1');
  await w.ipc.invoke('get-projects-root');
  const names = ['updateProject', 'setStarredOrder', 'setProjectIcon', 'projectIcon', 'deleteProject', 'detachFolder', 'createTrack', 'updateTrack', 'projectsRoot'];
  const seen = names.flatMap((name) => w.called(name));
  assert.deepEqual(seen, [
    ['updateProject', 'p1', { a: 1 }],
    ['updateProject', 'p1', {}],
    ['setStarredOrder', ['p2', 'p1']],
    ['setProjectIcon', 'p1', 'png'],
    ['projectIcon', 'p1'],
    ['deleteProject', 'p1'],
    ['detachFolder', 'p1', '/f', { keep: true }],
    ['detachFolder', 'p1', '/f', {}],
    ['createTrack', 'p1', { name: 'T' }],
    ['createTrack', 'p1', {}],
    ['updateTrack', 't1', { name: 'U' }],
    ['updateTrack', 't1', {}],
    ['projectsRoot'],
  ]);
});

test('an imported icon needs a project, and an image that cannot be made is the error', async () => {
  const w = world();
  assert.deepEqual(await w.ipc.invoke('import-project-icon', 'p1', 'ok.png', 'AAAA'), { from: 'setProjectIcon' });
  assert.deepEqual(w.called('setProjectIcon'), [['setProjectIcon', 'p1', 'PNG']]);
  assert.deepEqual(await w.ipc.invoke('import-project-icon', 'p1', 'bad.png', 'AAAA'), { error: 'not an image' });
  const missing = world({ dbModule: { getProject: () => null } });
  assert.deepEqual(await missing.ipc.invoke('import-project-icon', 'p1', 'ok.png', 'AAAA'), { error: 'Project not found' });
});

test('a folder is attached and remembered unless it fails, and a spec of nothing is passed as {}', async () => {
  const w = world();
  assert.deepEqual(await w.ipc.invoke('attach-project-folder', 'p1', { path: '/new' }), { ok: true });
  assert.deepEqual(w.called('setSetting'), [['setSetting', 'lastAdded', '/new']]);
  assert.deepEqual(await w.ipc.invoke('attach-project-folder', 'p1', { path: '/bad', fail: true }), { error: 'no' });
  assert.equal(w.called('setSetting').length, 1);
  const none = world({ projects: { attachFolder: async () => null } });
  assert.equal(await none.ipc.invoke('attach-project-folder', 'p1', { path: '/p' }), null);
  assert.equal(none.called('setSetting').length, 1);
  const bare = world({ projects: { attachFolder: async (id, spec) => ({ error: 'no folder', spec }) } });
  assert.deepEqual(await bare.ipc.invoke('attach-project-folder', 'p1', undefined), { error: 'no folder', spec: {} });
});

test('a session is placed in a project and a track, and the live one and the labels kept of it follow', async () => {
  const labels = [];
  const pty = { relabel: (given) => labels.push(given) };
  const terminal = { isPlainTerminal: true, projectId: 'old', trackId: 'old', pty };
  // A CLI that has said nothing yet is listed where the live session says; this one runs with no herdr-core.
  const agent = { projectId: 'old', trackId: 'old', pty: {} };
  const w = world({
    activeSessions: new Map([
      ['term', terminal],
      ['agent', agent],
    ]),
  });
  assert.deepEqual(await w.ipc.invoke('set-session-assignment', 'term', 'p1', 't1'), { ok: true, projectId: 'p1', trackId: 't1' });
  assert.deepEqual([terminal.projectId, terminal.trackId], ['p1', 't1']);
  await w.ipc.invoke('set-session-assignment', 'term', '', 't1');
  assert.deepEqual([terminal.projectId, terminal.trackId], [null, null], 'no project: no track either');
  assert.deepEqual(labels, [
    { projectId: 'p1', trackId: 't1' },
    { projectId: '', trackId: '' },
  ]);
  await w.ipc.invoke('set-session-assignment', 'agent', 'p1', 't1');
  assert.deepEqual([agent.projectId, agent.trackId], ['p1', 't1']);
  await w.ipc.invoke('set-session-assignment', 'none', undefined, undefined);
  assert.deepEqual(w.called('assignSession').at(-1), ['assignSession', 'none', null, null]);
  assert.deepEqual(await w.ipc.invoke('set-session-assignment', 'bad', 'p1', 't1'), { error: 'unknown session' });
  assert.deepEqual([terminal.projectId, terminal.trackId], [null, null]);
});

test('deleting a track names it on the sessions that were in it and stops those archived; a failure changes nothing', async () => {
  const killed = [];
  const session = (extra = {}) => ({ trackId: 't1', pty: { kill: () => killed.push('x') }, ...extra });
  const sessions = new Map([
    ['raw', session({ isPlainTerminal: true })],
    ['inTrack', session()],
    ['listed', session({ trackId: null })],
    ['done', session({ exited: true })],
    ['other', session({ trackId: 't2' })],
  ]);
  const w = world({ activeSessions: sessions });
  const result = await w.ipc.invoke('delete-track', 't1', { archiveSessions: true });
  assert.deepEqual(result, { sessionIds: ['s-listed'], archived: true });
  assert.deepEqual(w.called('setSessionAssignment'), [['setSessionAssignment', 'raw', 'p1', 't1']]);
  assert.equal(sessions.get('inTrack').formerTrackName, 'Track');
  assert.equal(sessions.get('inTrack').stopRequested, true);
  assert.equal(sessions.get('done').stopRequested, undefined, 'an exited session is not stopped');
  assert.equal(sessions.get('other').formerTrackName, undefined);
  assert.equal(killed.length, 2, 'the raw terminal and the one in the track are stopped');
  const kept = world({ activeSessions: new Map([['s', session()]]) });
  await kept.ipc.invoke('delete-track', 't1');
  assert.equal(kept.ctx.activeSessions.get('s').stopRequested, undefined, 'without archiving, nothing is stopped');
  assert.equal(kept.ctx.activeSessions.get('s').trackId, null);
  assert.deepEqual(await world().ipc.invoke('delete-track', 't-fail'), { error: 'cannot' });
  assert.deepEqual(await world({ dbModule: { getTrack: () => null } }).ipc.invoke('delete-track', 't1'), { error: 'Track not found' });
  const sturdy = world({
    activeSessions: new Map([
      [
        's',
        session({
          pty: {
            kill: () => {
              throw new Error('gone');
            },
          },
        }),
      ],
    ]),
  });
  await sturdy.ipc.invoke('delete-track', 't1', { archiveSessions: true });
  assert.deepEqual(sturdy.log.errors, ['[delete-track] stop failed']);
});

test('the project list fills the cache first when the index has not finished, and is built from it afterwards', () => {
  const filling = world({ sessionIndexer: { initialComplete: false }, isCachePopulated: () => false });
  assert.deepEqual(filling.ipc.invoke('get-projects', false), []);
  assert.equal(filling.called('populateCacheViaWorker').length, 1);
  const searchless = world({ sessionIndexer: { initialComplete: false }, isSearchIndexPopulated: () => false });
  assert.deepEqual(searchless.ipc.invoke('get-projects'), []);
  const w = world({ sessionIndexer: { initialComplete: false } });
  assert.deepEqual(w.ipc.invoke('get-projects', 'archived'), ['built']);
  assert.deepEqual([w.called('reconcile').length, w.called('sweepPendingLaunches').length], [1, 0]);
  w.log.pending = true;
  w.ipc.invoke('get-projects');
  assert.equal(w.called('sweepPendingLaunches').length, 1);
  const broken = world({
    reconcileCacheFromFilesystem: () => {
      throw new Error('disk');
    },
  });
  assert.deepEqual(broken.ipc.invoke('get-projects'), []);
  assert.deepEqual(broken.log.errors, ['Error listing projects:']);
});

test('once the index is complete, the lists asked for one after the other check the folders once every 30 seconds', (t) => {
  mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => mock.timers.reset());
  const w = world();
  for (let i = 0; i < 4; i++) assert.deepEqual(w.ipc.invoke('get-projects', false), ['built'], 'the list itself is always built');
  assert.equal(w.called('reconcile').length, 1);
  mock.timers.tick(30_000);
  assert.equal(w.called('reconcile').length, 2, 'a change the watcher missed is found at the end of the wait');
  mock.timers.tick(30_000);
  assert.equal(w.called('reconcile').length, 2, 'with no list asked for, the folders are left alone');
});

test('a check of the folders that fails after the wait is logged, and the next one still comes', (t) => {
  mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => mock.timers.reset());
  let checks = 0;
  const w = world({
    reconcileCacheFromFilesystem: () => {
      if (++checks === 2) throw new Error('disk');
    },
  });
  w.ipc.invoke('get-projects');
  w.ipc.invoke('get-projects');
  mock.timers.tick(30_000);
  assert.deepEqual(w.log.errors, ['Error checking the session folders:']);
  w.ipc.invoke('get-projects');
  mock.timers.tick(30_000);
  assert.equal(checks, 3);
});
