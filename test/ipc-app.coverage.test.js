// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// ipc/app.ts: the handlers the existing tests leave: the clipboard and the unsaved-changes question, the plans and
// the memories when something fails, the stats refresh and the usage with their caches, the opened files, the
// version, the licences and the updater.
const srcPaths = require('../testing/paths');
const { fakeIpc } = require('../testing/fake-ipc');
const { test, mock, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createClaudeAccounts } = require(srcPaths.file('claude-accounts'));
const app = require(srcPaths.file('ipc/app'));

let home, work, accounts, settings;
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); return file; };

beforeEach(() => {
  home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ipc-app-')));
  settings = {};
  accounts = createClaudeAccounts({ home, env: {}, getSetting: k => settings[k] ?? null, setSetting: (k, v) => { settings[k] = v; } });
  fs.mkdirSync(path.join(home, '.claude', 'projects'), { recursive: true });
  work = accounts.add('~/.claude-work').id;
});
afterEach(() => {
  mock.timers.reset();
  fs.rmSync(home, { recursive: true, force: true });
});

function scanMdFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith('.md')).map(f => ({ filename: f, filePath: path.join(dir, f), modified: fs.statSync(path.join(dir, f)).mtime.toISOString() }));
}

/** register() with fakes for everything the handlers get from main.ts; `over` replaces any of them. */
function world(over = {}) {
  const ipc = fakeIpc();
  const log = { errors: [], warns: [], deleted: [], boxes: [], upserted: [] };
  const consoleErrors = [];
  const claudeDir = path.join(home, '.claude');
  const ctx = {
    claudeAccounts: accounts,
    claudeAccountPrefix: (shell, dir) => `PREFIX(${shell},${dir}) `,
    app: { getVersion: () => '1.2.3' },
    autoUpdater: null,
    unsavedClose: { thenInstall: async (install) => { log.asked = (log.asked ?? 0) + 1; if (log.settled !== false) install(); } },
    BrowserWindow: { fromWebContents: () => null },
    CLAUDE_DIR: claudeDir,
    cleanPtyEnv: { PATH: '/bin' },
    clipboard: { writeText: text => log.clip = text },
    codexAuth: { fetchAndTransformUsage: async () => ({ codex: 1 }) },
    console: { error: (...args) => consoleErrors.push(args[0]) },
    dbModule: { getSlugSessions: () => ['slug'], listProjects: () => ['row'] },
    DEFAULT_HARNESS: 'claude',
    deleteSearchType: type => log.deleted.push(type),
    deriveProjectPath: (folderPath, folder) => (folder === '-no-path' ? null : `/derived${folder}`),
    describeOpenedFilesState: state => ({ described: state }),
    dialog: { showMessageBox: async (...args) => { log.boxes.push(args); return { response: log.response ?? 0 }; } },
    fetchAndTransformUsage: async dir => ({ usage: dir ?? null }),
    folderToShortPath: folder => `short${folder}`,
    fs,
    getSetting: () => ({}),
    harnessEnabled: () => true,
    indexOpenedFiles: state => { log.indexed = state; },
    licenseDocuments: { list: () => ['l'], read: id => `read ${id}`, open: id => `open ${id}` },
    linkPlans: (plans, slugs, resolver) => ({ plans, slugs, resolver }),
    log: { error: (...args) => log.errors.push(args[0]), warn: (...args) => log.warns.push(args[0]) },
    mainWindow: { id: 'main-window', isDestroyed: () => false },
    openedFiles: {
      checkDroppedPaths: paths => ({ files: paths.filter(p => p.startsWith('/')), rejected: paths.filter(p => !p.startsWith('/')) }),
      addOpened: (state, files) => ({ ...state, added: files }),
      isFilePath: file => typeof file === 'string' && file.startsWith('/'),
      removeOpened: (state, file) => ({ ...state, removed: file }),
      setPinned: (state, file, pinned) => ({ ...state, pinned: [file, pinned] }),
      movePinned: (state, file, to) => ({ ...state, moved: [file, to] }),
      setProjectPinned: (state, key, pinned) => ({ ...state, projectPinned: [key, pinned] }),
      movePinnedProject: (state, key, to) => ({ ...state, projectMoved: [key, to] }),
    },
    os: { homedir: () => '/the/home' },
    path,
    PLANS_DIR: path.join(claudeDir, 'plans'),
    projectResolver: (rows, forCwd) => ({ rows, forCwd }),
    projects: { projectForCwd: () => 'project' },
    PROJECTS_DIR: path.join(claudeDir, 'projects'),
    pty: { spawn: (...args) => { log.spawned = args; return 'pty'; } },
    readOpenedFilesState: () => ({ state: true }),
    readPlans: dir => (fs.existsSync(dir) ? fs.readdirSync(dir).map(f => ({ filename: f, title: f, content: `body of ${f}`, modified: fs.statSync(path.join(dir, f)).mtime.toISOString() })) : []),
    refreshStatsCache: async (file, run) => ({ file, ran: run(), statsError: log.statsError }),
    resolveShell: name => ({ path: `/bin/${name || 'default-shell'}`, args: ['-l'] }),
    runStatsCommand: options => options,
    saveOpenedFilesState: (state, options) => ({ saved: state, options }),
    scanMdFiles,
    SETTING_DEFAULTS: { shellProfile: 'bash' },
    shellArgs: (shell, command, extra) => [shell, command, ...extra],
    STATS_CACHE_PATH: path.join(claudeDir, 'stats-cache.json'),
    upsertSearchEntries: entries => log.upserted.push(...entries),
    ...over,
  };
  app.register(ipc.ipcMain, ctx);
  return { ipc, ctx, log, consoleErrors, invoke: (channel, ...args) => ipc.invoke(channel, ...args) };
}

test('the clipboard takes a string and nothing else', () => {
  const w = world();
  w.invoke('clipboard-write-text', 'copied');
  assert.equal(w.log.clip, 'copied');
  w.invoke('clipboard-write-text', 42);
  assert.equal(w.log.clip, 'copied');
});

test('the unsaved-changes question names the file, asks over the window that asked, and maps the button', async () => {
  const live = { id: 'sender-window', isDestroyed: () => false };
  const w = world({ BrowserWindow: { fromWebContents: () => live } });
  w.log.response = 1;
  assert.equal(await w.ipc.handlers.get('confirm-unsaved-changes')({ sender: {} }, 'a.txt'), 'discard');
  assert.equal(w.log.boxes[0][0].id, 'sender-window');
  assert.equal(w.log.boxes[0][1].message, 'Do you want to save the changes you made to a.txt?');
  w.log.response = 0;
  assert.equal(await w.ipc.handlers.get('confirm-unsaved-changes')({ sender: {} }, ''), 'save');
  assert.match(w.log.boxes[1][1].message, /to this file\?$/);
  w.log.response = 2;
  assert.equal(await w.ipc.handlers.get('confirm-unsaved-changes')({ sender: {} }, 5), 'cancel');
  w.log.response = 9;
  assert.equal(await w.ipc.handlers.get('confirm-unsaved-changes')({ sender: {} }), 'cancel', 'a button that is not known is Cancel');
});

test('the unsaved-changes question falls back to the main window, and to no window at all', async () => {
  const gone = world({ BrowserWindow: { fromWebContents: () => ({ isDestroyed: () => true }) } });
  await gone.ipc.handlers.get('confirm-unsaved-changes')({ sender: {} }, 'a');
  assert.equal(gone.log.boxes[0][0].id, 'main-window');
  const noEvent = world();
  await noEvent.ipc.handlers.get('confirm-unsaved-changes')(null, 'a');
  assert.equal(noEvent.log.boxes[0][0].id, 'main-window');
  const none = world({ mainWindow: null });
  await none.ipc.handlers.get('confirm-unsaved-changes')(null, 'a');
  assert.equal(none.log.boxes[0].length, 1);
  const destroyed = world({ mainWindow: { isDestroyed: () => true } });
  await destroyed.ipc.handlers.get('confirm-unsaved-changes')(null, 'a');
  assert.equal(destroyed.log.boxes[0].length, 1);
});

test('the plans of every account are listed newest first and linked; a search index or a database that fails does not lose them', () => {
  const older = write(path.join(home, '.claude', 'plans', 'a.md'), '# A');
  write(path.join(work, 'plans', 'b.md'), '# B');
  fs.utimesSync(older, new Date('2020-01-01'), new Date('2020-01-01'));
  const w = world({ upsertSearchEntries: () => { throw new Error('no index'); } });
  const linked = w.invoke('get-plans');
  assert.deepEqual(linked.plans.map(p => p.filename), ['b.md', 'a.md']);
  assert.equal(linked.plans[0].dir, path.join(work, 'plans'));
  assert.equal(linked.plans[1].dir, undefined);
  assert.deepEqual([linked.slugs, linked.resolver.rows], [['slug'], ['row']]);
  const failing = world({ dbModule: { getSlugSessions: () => { throw new Error('locked'); }, listProjects: () => [] } });
  const unlinked = failing.invoke('get-plans');
  assert.deepEqual(unlinked.slugs, []);
  assert.deepEqual(failing.consoleErrors, ['Error linking plans to sessions:']);
});

test('a plan list that cannot be read is an empty list, and a plan that cannot be read is empty', () => {
  const w = world({ readPlans: () => { throw new Error('unreadable'); } });
  assert.deepEqual(w.invoke('get-plans'), []);
  assert.deepEqual(w.consoleErrors, ['Error reading plans:']);
  assert.deepEqual(w.invoke('read-plan', 'missing.md'), { content: '', filePath: '' });
  assert.deepEqual(w.consoleErrors, ['Error reading plans:', 'Error reading plan:']);
});

test('a plan is saved inside a plans folder only, and a write that fails answers the error', () => {
  const w = world();
  const inside = write(path.join(home, '.claude', 'plans', 'p.md'), 'old');
  assert.deepEqual(w.invoke('save-plan', inside, 'new'), { ok: true });
  assert.equal(fs.readFileSync(inside, 'utf8'), 'new');
  assert.deepEqual(w.invoke('save-plan', path.join(home, 'x.md'), 'new'), { ok: false, error: 'path outside plans directory' });
  const failing = world({ fs: { ...fs, writeFileSync: () => { throw new Error('read-only'); } } });
  assert.deepEqual(failing.invoke('save-plan', inside, 'new'), { ok: false, error: 'read-only' });
  assert.deepEqual(failing.consoleErrors, ['Error saving plan:']);
});

test('the stats are read from the account file; no CLI, no file, or rubbish in it gives null', () => {
  const stats = write(path.join(home, '.claude', 'stats-cache.json'), '{"total":3}');
  const w = world();
  assert.deepEqual(w.invoke('get-stats'), { total: 3 });
  assert.deepEqual(w.invoke('get-stats', 'default'), { total: 3 });
  assert.equal(w.invoke('get-stats', '/not/an/account'), null);
  assert.equal(w.invoke('get-stats', work), null, 'the other account has no file yet');
  fs.writeFileSync(stats, 'not json');
  assert.equal(w.invoke('get-stats'), null);
  assert.deepEqual(w.consoleErrors, ['Error reading stats cache:']);
  assert.equal(world({ harnessEnabled: () => false }).invoke('get-stats'), null);
});

test('a stats refresh runs the CLI in a terminal of its own, with the account folder, and joins the usage', async () => {
  const w = world({ getSetting: () => ({ shellProfile: 'zsh' }) });
  const result = await w.invoke('refresh-stats', work);
  assert.equal(result.file, path.join(work, 'stats-cache.json'));
  assert.deepEqual(result.usage, { usage: work });
  const run = result.ran;
  assert.equal(run.shell, '/bin/zsh');
  assert.deepEqual(run.args, ['/bin/zsh', `PREFIX(/bin/zsh,${work}) claude "/stats"`, '-l']);
  assert.equal(run.options.cwd, '/the/home');
  assert.equal(run.options.env.CLAUDE_CONFIG_DIR, work);
  assert.equal(run.options.env.TERM_PROGRAM, 'iTerm.app');
  assert.equal(run.options.env.PATH, '/bin');
  assert.equal(run.spawn('shell', ['a'], { o: 1 }), 'pty');
  assert.deepEqual(w.log.spawned, ['shell', ['a'], { o: 1 }]);
});

test("the app's own stats refresh has no config folder or prefix, uses the default shell profile, and a failing usage is {}", async () => {
  const w = world({ getSetting: () => null, fetchAndTransformUsage: async () => { throw new Error('offline'); }, resolveShell: () => ({ path: '/bin/sh' }) });
  const result = await w.invoke('refresh-stats');
  assert.equal(result.file, path.join(home, '.claude', 'stats-cache.json'));
  assert.deepEqual(result.usage, {});
  assert.deepEqual(result.ran.args, ['/bin/sh', 'claude "/stats"']);
  assert.equal('CLAUDE_CONFIG_DIR' in result.ran.options.env, false);
  const empty = world({ fetchAndTransformUsage: async () => null });
  assert.deepEqual((await empty.invoke('refresh-stats')).usage, {});
  const shells = [];
  const named = world({ resolveShell: name => { shells.push(name); return { path: '/bin/x', args: [] }; } });
  await named.invoke('refresh-stats');
  assert.deepEqual(shells, ['bash'], 'the default profile of the settings');
});

test('a stats refresh that is running is joined, an error of the refresh is logged, and disabled or unknown accounts have none', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const w = world({ refreshStatsCache: async (file) => { await gate; return { file, statsError: 'tty failed' }; } });
  const first = w.invoke('refresh-stats');
  const second = w.invoke('refresh-stats');
  assert.equal(await Promise.race([second, Promise.resolve('pending')]), 'pending');
  release();
  const [one, two] = await Promise.all([first, second]);
  assert.equal(one.file, two.file);
  assert.deepEqual(w.log.warns, ['Error refreshing stats:']);
  assert.deepEqual(await world({ harnessEnabled: () => false }).invoke('refresh-stats'), { stats: null, usage: {} });
  assert.equal((await w.invoke('refresh-stats', '/nope')).usage._error, true);
});

test('the usage of an account is kept for a minute, fetched again on force or after it, and a failure answers {}', async () => {
  mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const asked = [];
  const w = world({ fetchAndTransformUsage: async (dir) => { asked.push(dir ?? null); return dir ? { usage: asked.length } : null; } });
  assert.deepEqual(await w.invoke('get-usage'), {}, 'the app own account: nothing from the API is {}');
  assert.deepEqual(await w.invoke('get-usage', work), { usage: 2 });
  assert.deepEqual(await w.invoke('get-usage', work), { usage: 2 });
  mock.timers.setTime(1_059_000);
  await w.invoke('get-usage', work);
  assert.equal(asked.length, 2, 'still kept at 59 s');
  mock.timers.setTime(1_060_000);
  assert.deepEqual(await w.invoke('get-usage', work), { usage: 3 });
  assert.deepEqual(await w.invoke('get-usage', work, true), { usage: 4 });
  assert.deepEqual(await w.invoke('get-usage', work, 'yes'), { usage: 4 }, 'only a literal true forces');
  assert.equal((await w.invoke('get-usage', '/nope'))._error, true);
  assert.deepEqual(await world({ harnessEnabled: () => false }).invoke('get-usage'), {});
  const failing = world({ fetchAndTransformUsage: async () => { throw new Error('limit'); } });
  assert.deepEqual(await failing.invoke('get-usage', work), {});
  assert.deepEqual(failing.log.errors, ['Error fetching usage:']);
  const nothing = world({ fetchAndTransformUsage: async () => null });
  assert.deepEqual(await nothing.invoke('get-usage', work), {});
});

test('the codex usage is fetched only for a CLI that is on, and a failure answers {}', async () => {
  assert.deepEqual(await world().invoke('get-codex-usage'), { codex: 1 });
  assert.deepEqual(await world({ harnessEnabled: () => false }).invoke('get-codex-usage'), {});
  assert.deepEqual(await world({ codexAuth: { fetchAndTransformUsage: async () => null } }).invoke('get-codex-usage'), {});
  const failing = world({ codexAuth: { fetchAndTransformUsage: async () => { throw new Error('signed out'); } } });
  assert.deepEqual(await failing.invoke('get-codex-usage'), {});
  assert.deepEqual(failing.log.errors, ['Error fetching codex usage:']);
});

test('a memory is read when it is a .md file under ~/.claude or one that exists, and saved only when it exists', () => {
  const w = world();
  const inside = write(path.join(home, '.claude', 'CLAUDE.md'), 'rules');
  const outside = write(path.join(home, 'elsewhere', 'NOTES.md'), 'notes');
  assert.equal(w.invoke('read-memory', inside), 'rules');
  assert.equal(w.invoke('read-memory', outside), 'notes');
  assert.equal(w.invoke('read-memory', path.join(home, 'elsewhere', 'gone.md')), '');
  assert.equal(w.invoke('read-memory', path.join(home, '.claude', 'file.txt')), '');
  assert.equal(w.invoke('read-memory', path.join(home, '.claude', 'gone.md')), '', 'under ~/.claude but not there: the read fails and is logged');
  assert.deepEqual(w.consoleErrors, ['Error reading memory file:']);
  assert.deepEqual(w.invoke('save-memory', inside, 'new rules'), { ok: true });
  assert.equal(fs.readFileSync(inside, 'utf8'), 'new rules');
  assert.deepEqual(w.invoke('save-memory', path.join(home, 'x.txt'), 'x'), { ok: false, error: 'not a .md file' });
  assert.deepEqual(w.invoke('save-memory', path.join(home, 'gone.md'), 'x'), { ok: false, error: 'file does not exist' });
  const failing = world({ fs: { ...fs, writeFileSync: () => { throw new Error('read-only'); } } });
  assert.deepEqual(failing.invoke('save-memory', inside, 'x'), { ok: false, error: 'read-only' });
});

test('the opened files are read and indexed, dropped paths are checked, and a path that is not a file changes nothing', () => {
  const w = world();
  assert.deepEqual(w.invoke('get-opened-files'), { described: { state: true } });
  assert.deepEqual(w.log.indexed, { state: true });
  assert.deepEqual(w.invoke('add-opened-files', ['/a', 'relative']), { saved: { state: true, added: ['/a'] }, options: { reindex: true }, added: ['/a'], rejected: ['relative'] });
  assert.deepEqual(w.invoke('add-opened-files', ['relative']), { described: { state: true }, added: [], rejected: ['relative'] });
  assert.deepEqual(w.invoke('remove-opened-file', '/a'), { saved: { state: true, removed: '/a' }, options: { reindex: true } });
  assert.deepEqual(w.invoke('remove-opened-file', 'relative'), { described: { state: true } });
  assert.deepEqual(w.invoke('set-file-pinned', '/a', 1), { saved: { state: true, pinned: ['/a', true] }, options: undefined });
  assert.deepEqual(w.invoke('set-file-pinned', 'relative', 1), { described: { state: true } });
  assert.deepEqual(w.invoke('move-pinned-file', '/a', 2), { saved: { state: true, moved: ['/a', 2] }, options: undefined });
  assert.deepEqual(w.invoke('move-pinned-file', 'relative', 2), { described: { state: true } });
  assert.deepEqual(w.invoke('set-files-project-pinned', 'k', 0), { saved: { state: true, projectPinned: ['k', false] }, options: undefined });
  assert.deepEqual(w.invoke('move-pinned-files-project', 'k', 3), { saved: { state: true, projectMoved: ['k', 3] }, options: undefined });
});

test('the version, the licence documents and the updater', () => {
  const w = world();
  assert.equal(w.invoke('get-app-version'), '1.2.3');
  assert.deepEqual(w.invoke('license-documents-list'), ['l']);
  assert.equal(w.invoke('license-documents-read', 'mit'), 'read mit');
  assert.equal(w.invoke('license-documents-open', 'mit'), 'open mit');
  assert.deepEqual(w.invoke('updater-check'), { available: false, dev: true });
  assert.equal(w.invoke('updater-download'), undefined);
  assert.equal(w.invoke('updater-install'), undefined);
  const calls = [];
  const live = world({ autoUpdater: { checkForUpdates: () => 'checking', downloadUpdate: () => 'downloading', quitAndInstall: () => calls.push('install') } });
  assert.equal(live.invoke('updater-check'), 'checking');
  assert.equal(live.invoke('updater-download'), 'downloading');
  live.invoke('updater-install');
  assert.deepEqual(calls, ['install']);
  assert.equal(live.log.asked, 1);
});

test('an update is installed only once the untitled files are settled', () => {
  const calls = [];
  const live = world({ autoUpdater: { checkForUpdates: () => 'checking', downloadUpdate: () => 'downloading', quitAndInstall: () => calls.push('install') } });
  live.log.settled = false;
  live.invoke('updater-install');
  assert.deepEqual(calls, []);
  assert.equal(live.log.asked, 1);
  const idle = world();
  idle.invoke('updater-install');
  assert.equal(idle.log.asked, undefined);
});

test('the memories: global files per account, project files from the folder, the project and .claude, sorted, hidden projects left out', () => {
  const root = path.join(home, '.claude', 'projects');
  const proj = path.join(home, 'work', 'app');
  const other = path.join(home, 'work', 'other');
  write(path.join(root, '-app', 'recent.md'), 'recent');
  const old = write(path.join(root, '-old', 'old.md'), 'old');
  write(path.join(root, '-app', 'memory', 'MEMORY.md'), 'memory');
  write(path.join(root, '-hidden', 'h.md'), 'hidden');
  write(path.join(root, '-no-path', 'n.md'), 'no path');
  write(path.join(root, '-empty', 'x.txt'), 'nothing');
  write(path.join(root, '.git', 'g.md'), 'git');
  write(path.join(root, 'file-not-folder'), 'x');
  write(path.join(home, '.claude', 'CLAUDE.md'), 'global');
  write(path.join(proj, 'CLAUDE.md'), 'project rules');
  write(path.join(proj, 'GEMINI.md'), '   ');
  fs.mkdirSync(path.join(proj, 'agents.md'), { recursive: true });
  write(path.join(proj, '.claude', 'extra.md'), 'extra');
  write(path.join(proj, '.claude', 'commands', 'run.md'), 'run');
  write(path.join(other, 'agents.md'), 'agents');
  fs.utimesSync(old, new Date('2020-01-01'), new Date('2020-01-01'));
  const derived = { '-old': '/old/project', '-app': proj, '-hidden': '/hidden/project', '-empty': path.join(home, 'work', 'none'), '-other': other };
  write(path.join(root, '-other', 'o.md'), 'other');
  const w = world({
    deriveProjectPath: (_folderPath, folder) => (folder === '-no-path' ? null : derived[folder]),
    getSetting: () => ({ hiddenProjects: ['/hidden/project'] }),
  });
  const { global, projects } = w.invoke('get-memories');
  assert.deepEqual(global.files.map(f => [f.filename, f.displayPath]), [['CLAUDE.md', '~/.claude']]);
  assert.deepEqual(projects.map(p => p.shortName).sort(), ['old/project', 'short-no-path', 'work/app', 'work/other']);
  const group = projects.find(p => p.shortName === 'work/app');
  assert.equal(group.projectPath, proj);
  assert.equal(group.folder, '-app');
  const sources = group.files.map(f => `${f.source}:${f.filename}:${f.displayPath}`);
  assert.deepEqual(sources.sort(), [
    'claude-home:MEMORY.md:~/.claude', 'claude-home:recent.md:~/.claude', 'project:CLAUDE.md:work/app/',
    'project:extra.md:work/app/.claude/', 'project:run.md:work/app/.claude/commands/',
  ]);
  assert.equal(projects.find(p => p.shortName === 'short-no-path').projectPath, '');
  assert.equal(projects.at(-1).shortName, 'old/project', 'the project whose newest file is the oldest is last');
  assert.deepEqual(w.log.deleted, ['memory']);
  assert.ok(w.log.upserted.some(e => e.title === 'work/app CLAUDE.md'));
  assert.ok(w.log.upserted.some(e => e.title === 'Global CLAUDE.md' && e.body === 'global'));
});

test('a project of two accounts is one group, a root that is gone is skipped, and a failing scan or index is logged or ignored', () => {
  write(path.join(home, '.claude', 'projects', '-app', 'a.md'), 'a');
  write(path.join(work, 'projects', '-app', 'b.md'), 'b');
  write(path.join(work, 'projects', '-app', 'a.md'), 'same name');
  const w = world({ getSetting: () => null, deriveProjectPath: () => '/shared/app', upsertSearchEntries: () => { throw new Error('no index'); } });
  const { projects } = w.invoke('get-memories');
  assert.equal(projects.length, 1);
  assert.equal(projects[0].files.length, 3);
  assert.equal(projects[0].folder, '-app', 'the folder name for the app own projects folder');
  fs.rmSync(path.join(work, 'projects'), { recursive: true });
  assert.equal(world({ deriveProjectPath: () => '/shared/app' }).invoke('get-memories').projects.length, 1);
  const failing = world({ fs: { ...fs, readdirSync: () => { throw new Error('denied'); } } });
  assert.deepEqual(failing.invoke('get-memories').projects, []);
  assert.deepEqual(failing.consoleErrors, ['Error scanning memories:']);
  const second = path.join(work, 'projects', '-app');
  write(path.join(second, 'c.md'), 'c');
  const again = world({ deriveProjectPath: () => null });
  const folders = again.invoke('get-memories').projects.map(p => p.folder);
  assert.ok(folders.includes(second), 'a folder of another account is named by its path');
});
