// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the app reads and writes for every Claude account, not only ~/.claude:
// the conversations, the plans, the memories, the side questions, the usage
// and the stats.
const srcPaths = require('../testing/paths');
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const load = (name) => require(srcPaths.file(name));
const { createClaudeAccounts } = load('claude-accounts');

let home, work, accounts;
const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
};
const transcript = (id, cwd) => JSON.stringify({ type: 'user', cwd, sessionId: id, timestamp: '2026-01-01T00:00:00Z', message: { role: 'user', content: `hello ${id}` } }) + '\n';

beforeEach(() => {
  home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'accounts-app-')));
  const settings = {};
  accounts = createClaudeAccounts({
    home,
    env: {},
    getSetting: (k) => settings[k] ?? null,
    setSetting: (k, v) => {
      settings[k] = v;
    },
  });
  fs.mkdirSync(path.join(home, '.claude', 'projects'), { recursive: true });
  work = accounts.add('~/.claude-work').id;
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

function appHandlers(over = {}) {
  const handlers = {};
  const claude = load('harnesses/claude');
  const plans = load('plans-source');
  load('ipc/app').register(
    {
      handle: (channel, fn) => {
        handlers[channel] = (...args) => fn(null, ...args);
      },
      on() {},
    },
    {
      claudeAccounts: accounts,
      claudeAccountPrefix: load('shell-profiles').claudeAccountPrefix,
      DEFAULT_HARNESS: 'claude',
      harnessEnabled: () => true,
      PLANS_DIR: path.join(home, '.claude', 'plans'),
      PROJECTS_DIR: path.join(home, '.claude', 'projects'),
      CLAUDE_DIR: path.join(home, '.claude'),
      STATS_CACHE_PATH: path.join(home, '.claude', 'stats-cache.json'),
      console,
      fs,
      path,
      os,
      log: console,
      dbModule: { getSlugSessions: () => [], listProjects: () => [] },
      projects: {},
      readPlans: plans.readPlans,
      linkPlans: plans.linkPlans,
      projectResolver: plans.projectResolver,
      deleteSearchType() {},
      upsertSearchEntries() {},
      getSetting: () => ({}),
      deriveProjectPath: claude.deriveProjectPath,
      folderToShortPath: (f) => f,
      scanMdFiles: (dir) =>
        fs.existsSync(dir)
          ? fs
              .readdirSync(dir)
              .filter((f) => f.endsWith('.md'))
              .map((f) => ({ filename: f, filePath: path.join(dir, f), modified: '2026-01-01T00:00:00Z' }))
          : [],
      ...over,
    },
  );
  return handlers;
}

test('the conversations of every account are indexed, and those of a closed one can be found again', async () => {
  const cache = load('session-cache');
  const rows = new Map();
  const meta = new Map();
  const root = path.join(home, '.claude', 'projects');
  write(path.join(root, '-app', 'mine.jsonl'), transcript('mine', '/app'));
  const theirs = write(path.join(work, 'projects', '-app', 'theirs.jsonl'), transcript('theirs', '/app'));
  const nothing = () => {};
  cache.init({
    PROJECTS_DIR: root,
    claudeRoots: () => accounts.projectsRoots().map((r) => r.root),
    activeSessions: new Map(),
    log: console,
    db: {
      getCachedByFolder: (f) => [...rows.values()].filter((r) => r.folder === f),
      getCachedSession: (id) => rows.get(id) || null,
      upsertCachedSessions: (list) => list.forEach((r) => rows.set(r.sessionId, r)),
      deleteCachedSession: (id) => rows.delete(id),
      deleteCachedFolder: nothing,
      deleteSearchFolder: nothing,
      deleteSearchSession: nothing,
      upsertSearchEntries: nothing,
      updateSearchTitle: nothing,
      updateCachedAiTitle: () => 0,
      setFolderMeta: (f, projectPath, indexMtimeMs) => meta.set(f, { projectPath, indexMtimeMs }),
      getAllFolderMeta: () => meta,
      getAllMeta: () => new Map(),
      getAllCached: () => [...rows.values()],
      getMeta: () => null,
      setName: nothing,
      getSetting: () => ({ disabledHarnesses: ['codex', 'opencode'] }),
      setSetting: nothing,
    },
  });
  await cache.reconcileCacheFromFilesystem();
  assert.deepEqual([...rows.keys()].sort(), ['mine', 'theirs']);
  assert.equal(rows.get('mine').folder, '-app');
  assert.equal(rows.get('theirs').sessionFile, theirs);
  assert.equal(accounts.idOfFolder(rows.get('theirs').folder), work);
  const projects = cache.buildProjectsFromCache();
  assert.deepEqual(
    projects.map((p) => [p.projectPath, p.sessions.length]),
    [['/app', 2]],
    'one group for the project',
  );
});

test('a plan of each account is read, also with the same file name, and saved only in a plans folder', async () => {
  const mine = write(path.join(home, '.claude', 'plans', 'otter.md'), '# Mine');
  const theirs = write(path.join(work, 'plans', 'otter.md'), '# Theirs');
  const indexed = [];
  const app = appHandlers({ upsertSearchEntries: (list) => indexed.push(...list.map((e) => e.id)) });
  const plans = app['get-plans']();
  assert.deepEqual(indexed.sort(), [path.join(work, 'plans', 'otter.md'), 'otter.md'].sort(), 'each is found in the search by its own key');
  assert.deepEqual(plans.map((p) => [p.title, p.dir]).sort(), [
    ['Mine', undefined],
    ['Theirs', path.join(work, 'plans')],
  ]);
  assert.equal(app['read-plan']('otter.md').filePath, mine);
  assert.equal(app['read-plan']('otter.md', path.join(work, 'plans')).filePath, theirs);
  assert.equal(app['read-plan']('otter.md', home).filePath, mine, 'a folder that is no account is not read');
  assert.equal(app['save-plan'](theirs, '# New').ok, true);
  assert.equal(app['save-plan'](path.join(work, 'settings.json'), '{}').ok, false);

  // With the version that was read, a plan Claude rewrote meanwhile is not written over.
  const read = app['read-plan']('otter.md');
  write(mine, '# Rewritten');
  const refused = app['save-plan'](mine, '# Mine, edited', { expectedVersion: read.version });
  assert.deepEqual([refused.ok, refused.code], [false, 'CHANGED']);
  assert.equal(fs.readFileSync(mine, 'utf8'), '# Rewritten');
  const saved = app['save-plan'](mine, '# Kept', { expectedVersion: refused.version });
  assert.equal(saved.ok, true);
  assert.equal(saved.version, app['read-plan']('otter.md').version);
  assert.equal(fs.readFileSync(mine, 'utf8'), '# Kept');
  // One that is gone is made again.
  fs.rmSync(mine);
  assert.equal(app['save-plan'](mine, '# Back', { expectedVersion: saved.version }).ok, true);
  assert.equal(fs.readFileSync(mine, 'utf8'), '# Back');
});

test('the memories of a project used with two accounts are one group', () => {
  for (const [root, id] of [
    [path.join(home, '.claude'), 'a'],
    [work, 'b'],
  ]) {
    write(path.join(root, 'projects', '-app', `${id}.jsonl`), transcript(id, '/app'));
    write(path.join(root, 'projects', '-app', 'memory', 'MEMORY.md'), id);
    write(path.join(root, 'CLAUDE.md'), id);
  }
  const { global, projects } = appHandlers()['get-memories']();
  assert.deepEqual(
    global.files.map((f) => f.displayPath),
    ['~/.claude', '~/.claude-work'],
  );
  assert.equal(projects.length, 1);
  assert.deepEqual(
    projects[0].files.map((f) => f.displayPath),
    ['~/.claude', '~/.claude-work'],
  );
});

test("an account's usage is its own, asked once a minute, and an unknown account has none: never another's", async (t) => {
  const asked = [];
  const refreshed = [];
  const { claudeUsage, createUsageCache } = load('usage-cache');
  const usage = createUsageCache({
    fetchRaw: async (dir) => {
      asked.push(dir ?? null);
      return { session: 1 };
    },
    transform: (raw) => raw,
    now: () => 1_000_000,
  });
  const real = claudeUsage.transformed;
  claudeUsage.transformed = usage.transformed;
  t.after(() => {
    claudeUsage.transformed = real;
  });
  const app = appHandlers({
    fetchAndTransformUsage: async (dir) => {
      refreshed.push(dir);
      return { session: 1 };
    },
  });
  await app['get-usage'](work);
  await app['get-usage'](work);
  await app['get-usage']('default');
  assert.deepEqual(asked, [work, null]);
  await app['get-usage'](work, true);
  assert.equal((await app['get-usage']('/etc'))._error, true);
  assert.deepEqual((await app['refresh-stats']('/etc')).usage._error, true);
  assert.equal(app['get-stats']('/etc'), null);
  assert.deepEqual(asked.slice(2), [work]);
  await app['get-usage']();
  assert.equal(asked.length, 3, "none named: the app's own, which was asked a moment ago");
  assert.deepEqual(refreshed, []);
  write(path.join(work, 'stats-cache.json'), '{"totalSessions":7}');
  assert.deepEqual(app['get-stats'](work), { totalSessions: 7 });
  write(path.join(home, '.claude', 'stats-cache.json'), '{"totalSessions":1}');
  assert.deepEqual(app['get-stats'](), { totalSessions: 1 });
});

test('the side questions of every account are read', () => {
  const { sideQuestionReader } = load('side-questions');
  const ask = (sessionId) => `${JSON.stringify({ display: '/btw why?', sessionId, timestamp: 1 })}\n`;
  write(accounts.historyFile('default'), ask('mine'));
  write(accounts.historyFile(work), ask('theirs'));
  const read = sideQuestionReader(() => accounts.ids().map(accounts.historyFile));
  assert.deepEqual([read('mine').length, read('theirs').length], [1, 1]);
});

test('a forgotten account takes its conversations out of the index, unless something uses it', () => {
  const handlers = {};
  const removed = [];
  let projects = [{ name: 'App', claudeConfigDir: work }];
  let schedules = [];
  const key = path.join(work, 'projects', '-app');
  load('ipc/claude-accounts').register(
    {
      handle: (channel, fn) => {
        handlers[channel] = (...args) => fn(null, ...args);
      },
    },
    () => ({
      accounts,
      DEFAULT_HARNESS: 'claude',
      liveSessions: () => [],
      listProjects: () => projects,
      listSchedules: () => schedules,
      indexedFolders: () => ['-app', key, 'codex/2026/01/01', '/elsewhere/projects/-app'],
      removeIndexedFolder: (f) => removed.push(f),
      accountsChanged() {},
    }),
  );
  assert.match(handlers['forget-claude-folder'](work).error, /App/);
  projects = [];
  schedules = [{ name: 'Nightly', sessionConfig: { claude: { claudeConfigDir: work } } }];
  assert.match(handlers['forget-claude-folder'](work).error, /Nightly/);
  schedules = [];
  assert.deepEqual(removed, []);
  assert.equal(handlers['forget-claude-folder'](work).ok, true);
  assert.deepEqual(removed, [key]);
  assert.equal(accounts.has(work), false);
});
