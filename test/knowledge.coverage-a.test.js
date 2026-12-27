// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// knowledge.ts, the edges of its settings, names, status and read-only calls:
// what a hand-edited or old setting does, how a worktree is named, what the
// status says when CBM fails or lists a graph inside a folder, and what a
// call without arguments asks.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { knowledge, setup, graphOn, listed } = require('../testing/knowledge-rig');

// --- start and settings ---

test('the module starts with its own log, locator and timers when it is given none', () => {
  const { db } = setup({ over: { log: undefined, locator: undefined, emit: undefined, timers: undefined, now: undefined, runConfig: undefined, fetchImpl: undefined } });
  assert.deepEqual(knowledge.settingsFor('p1'), knowledge.normalizeSettings(null));
  // Nothing listens: a change is still made, and nobody is told.
  assert.equal(knowledge.setSettings('p1', { mode: 'fast' }).settings.mode, 'fast');
  assert.equal(db.rows.settings.size, 1);
});

test('saved queries are named after their text when they have no name, and at most a hundred are kept', () => {
  const many = Array.from({ length: 120 }, (_, i) => ({ name: `q${i}`, query: `MATCH (n${i}) RETURN n` }));
  const settings = knowledge.normalizeSettings({
    savedQueries: [null, { query: 'MATCH (n) RETURN n' }, { name: '   ', query: 'x'.repeat(60) }, { name: 5, query: 'MATCH (m) RETURN m' }, { name: 'n'.repeat(120), query: 'MATCH (k) RETURN k' }, { query: '   ' }, { query: 7 }],
  });
  assert.deepEqual(
    settings.savedQueries.map((q) => q.name),
    ['MATCH (n) RETURN n', 'x'.repeat(40), 'MATCH (m) RETURN m', 'n'.repeat(80)],
  );
  assert.equal(knowledge.normalizeSettings({ savedQueries: many }).savedQueries.length, 100);
  assert.deepEqual(knowledge.normalizeSettings({ savedQueries: 'nope' }).savedQueries, []);
});

test('names, indexed, share and worktrees keep only absolute folders, and the flags only when they are true', () => {
  const settings = knowledge.normalizeSettings({
    names: { '/a': 'a', 'relative/b': 'b', '/c': 'bad name!', '/d': 7 },
    indexed: { '/a': true, '/b': false, '/c': 'yes', rel: true },
    share: { '/a': 1, '/b': true },
    worktrees: { '/w': true, '/x': null },
  });
  assert.deepEqual(settings.names, { '/a': 'a' });
  assert.deepEqual(settings.indexed, { '/a': true });
  assert.deepEqual(settings.share, { '/b': true });
  assert.deepEqual(settings.worktrees, { '/w': true });
  assert.deepEqual(knowledge.normalizeSettings({ names: ['/a'] }).names, {});
  assert.deepEqual(knowledge.normalizeSettings({ names: null }).names, {});
});

test('setSettings with no patch changes nothing but still answers, and a folder is unshared with false', () => {
  const { db, events } = setup();
  graphOn(db, 'p1', { share: { '/work/api': true } });
  const same = knowledge.setSettings('p1', null);
  assert.equal(same.settings.enabled, true);
  assert.deepEqual(same.settings.share, { '/work/api': true });
  assert.equal(events.at(-1).reason, 'settings');
  assert.deepEqual(knowledge.setSettings('p1', { share: { '/work/api': false, '/work/web': true } }).settings.share, { '/work/web': true });
});

test("turning the graph off tells the OpenCode side which folders were the project's, and a failure there is only logged", () => {
  const calls = [];
  const warned = [];
  const { db } = setup({
    projects: { p1: ['/work/api'], p2: ['/work/web'] },
    over: {
      onGraphOff: (...args) => calls.push(args),
      log: { warn: (...args) => warned.push(args) },
    },
  });
  graphOn(db, 'p1');
  graphOn(db, 'p2');
  knowledge.setSettings('p1', { enabled: false });
  assert.deepEqual(calls, [['p1', ['/work/api'], ['/work/web']]]);
  const failing = setup({
    over: {
      onGraphOff: () => {
        throw new Error('opencode is busy');
      },
      log: { warn: (...args) => warned.push(args) },
    },
  });
  graphOn(failing.db, 'p1');
  assert.equal(knowledge.setSettings('p1', { enabled: false }).ok, true);
  assert.deepEqual(warned.at(-1), ['[knowledge] could not take the graph away from OpenCode', 'opencode is busy']);
});

test("a deleted project loses its settings, and its project folder's graph goes when no other project has it", async () => {
  for (const withDelete of [true, false]) {
    const { db, client } = setup({
      withDelete,
      projects: { p1: [], p2: [] },
      projectExtra: { p1: { root: '/proj/one' }, p2: { root: '/proj/two' } },
      handlers: { delete_project: () => ({ ok: true }) },
    });
    db.setSetting('knowledge:p1', { enabled: true, names: { '/proj/one': 'one' } });
    db.setSetting('knowledge:p2', { enabled: true, names: { '/proj/two': 'two' } });
    // The project is gone from the database when the module is told (projects.js).
    db.rows.projects = db.rows.projects.filter((project) => project.id !== 'p1');
    assert.deepEqual(await knowledge.projectDeleted({ projectId: 'p1', root: '/proj/one' }), { ok: true, deleted: true });
    assert.deepEqual(
      client.calls.map((c) => [c.tool, c.args]),
      [['delete_project', { project: 'one' }]],
    );
    assert.equal(db.rows.settings.has('knowledge:p1'), !withDelete, withDelete ? 'removed' : 'set to null');
    if (!withDelete) assert.equal(db.getSetting('knowledge:p1'), null);
    // A root that is not an absolute path, or has no name, leaves the graph alone.
    assert.deepEqual(await knowledge.projectDeleted({ projectId: 'p2', root: 'proj/two' }), { ok: true, deleted: false });
    assert.deepEqual(await knowledge.projectDeleted({ projectId: 'p2', root: 5 }), { ok: true, deleted: false });
    assert.equal(client.calls.length, 1);
  }
  setup();
  assert.deepEqual(await knowledge.projectDeleted(), { ok: false });
  assert.deepEqual(await knowledge.projectDeleted({ root: '/x' }), { ok: false });
});

test('a project folder whose name is unknown, or still used by another project, is not deleted from CBM', async () => {
  const { db, client } = setup({
    projects: { p1: [], p2: ['/proj/shared'] },
    projectExtra: { p1: { root: '/proj/shared' } },
    handlers: { delete_project: () => ({ ok: true }) },
  });
  db.setSetting('knowledge:p1', { names: { '/proj/shared': 'shared' } });
  assert.deepEqual(await knowledge.projectDeleted({ projectId: 'p1', root: '/proj/shared' }), { ok: true, deleted: false });
  db.setSetting('knowledge:p1', {});
  assert.deepEqual(await knowledge.projectDeleted({ projectId: 'p1', root: '/proj/other' }), { ok: true, deleted: false });
  assert.deepEqual(client.calls, []);
});

test('the program path is absolute or nothing, and anything but an object changes nothing', () => {
  const { db, client, events } = setup();
  assert.deepEqual(knowledge.setGlobalSettings(null), { ok: true, settings: { binaryPath: null } });
  assert.deepEqual(knowledge.setGlobalSettings({ binaryPath: '/opt/cbm' }).settings, { binaryPath: '/opt/cbm' });
  assert.deepEqual(knowledge.setGlobalSettings({ binaryPath: '' }).settings, { binaryPath: null });
  assert.deepEqual(knowledge.setGlobalSettings({ binaryPath: '/opt/cbm' }).settings, { binaryPath: '/opt/cbm' });
  assert.deepEqual(knowledge.setGlobalSettings({ binaryPath: undefined }).settings, { binaryPath: null });
  assert.throws(() => knowledge.setGlobalSettings({ binaryPath: 'cbm' }), /must be absolute/);
  assert.throws(() => knowledge.setGlobalSettings({ binaryPath: 5 }), /must be absolute/);
  assert.equal(client.resets, 5);
  assert.equal(events.filter((e) => e.reason === 'binary').length, 5);
  assert.deepEqual(db.getSetting('knowledge'), { binaryPath: null });
  db.setSetting('knowledge', { binaryPath: 'relative' });
  assert.deepEqual(knowledge.globalSettings(), { binaryPath: null });
  db.setSetting('knowledge', 'junk');
  assert.deepEqual(knowledge.globalSettings(), { binaryPath: null });
});

// --- names ---

test('a graph without a root, or one whose root is the folder through a link, is read as it is', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-names-')));
  try {
    const real = path.join(dir, 'real');
    const link = path.join(dir, 'link');
    fs.mkdirSync(real);
    fs.symlinkSync(real, link);
    setup({
      projects: { p1: [real, '/work/none'] },
      handlers: { list_projects: listed({ name: 'noroot' }, { name: 'linked', root_path: link }, { name: 'none-too', root_path: '/else' }) },
    });
    assert.equal(await knowledge.nameFor('p1', real), 'linked');
    assert.equal(await knowledge.nameFor('p1', '/work/none'), 'none');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a folder with no usable name is called repo, and a worktree is named after its repository and branch', async () => {
  const { db } = setup({
    projects: {
      p1: [
        '/work/api',
        { path: '/work/api-feat', mode: 'worktree', sourcePath: '/work/api', branch: 'feat/x y' },
        { path: '/work/api-nobranch', mode: 'worktree', sourcePath: '/work/api', branch: null },
        { path: '/work/___', mode: 'worktree', sourcePath: '/work/api', branch: null },
        { path: '/work/loose', mode: 'worktree', sourcePath: null, branch: 'b' },
        { path: '/work/orphan-wt', mode: 'worktree', sourcePath: '/elsewhere/main', branch: 'z' },
        { path: '/work/known-wt', mode: 'worktree', sourcePath: '/indexed/src', branch: 'q' },
        '/work/___.',
      ],
    },
    handlers: { list_projects: listed({ name: 'billing', root_path: '/indexed/src' }) },
  });
  const names = {};
  for (const folder of db.listProjectFolders('p1')) names[folder.path] = await knowledge.nameFor('p1', folder.path);
  assert.deepEqual(names, {
    '/work/api': 'api',
    '/work/api-feat': 'api-wt-feat-x-y',
    '/work/api-nobranch': 'api-wt-api-nobranch',
    '/work/___': 'api-wt-worktree',
    '/work/loose': 'loose',
    '/work/orphan-wt': 'main-wt-z',
    '/work/known-wt': 'billing-wt-q',
    '/work/___.': 'repo',
  });
  assert.deepEqual(knowledge.settingsFor('p1').worktrees, {
    '/work/api-feat': true,
    '/work/api-nobranch': true,
    '/work/___': true,
    '/work/loose': true,
    '/work/orphan-wt': true,
    '/work/known-wt': true,
  });
});

test('the list of CBM graphs is read page after page, and stops at a page that says there is no more or is empty', async () => {
  const pages = [
    { projects: [{ name: 'a', root_path: '/a' }], has_more: true },
    { projects: [], has_more: true },
    { projects: [{ name: 'never', root_path: '/never' }], has_more: false },
  ];
  const offsets = [];
  const { client } = setup({
    projects: { p1: ['/work/web'] },
    handlers: {
      list_projects: (args) => {
        offsets.push(args.offset);
        return pages[offsets.length - 1];
      },
    },
  });
  assert.equal(await knowledge.nameFor('p1', '/work/web'), 'web');
  assert.deepEqual(offsets, [0, 500]);
  assert.equal(client.calls.length, 2);
  const single = setup({ projects: { p1: ['/work/web'] }, handlers: { list_projects: () => null } });
  assert.equal(await knowledge.nameFor('p1', '/work/web'), 'web');
  assert.equal(single.client.calls.length, 1);
  const open = setup({ projects: { p1: ['/work/web'] }, handlers: { list_projects: () => ({ projects: [{ name: 'x', root_path: '/x' }], has_more: true }) } });
  await knowledge.nameFor('p1', '/work/web');
  assert.equal(open.client.calls.length, 10, 'at most ten pages');
});

// --- status ---

test('the status of a worktree says its repository and branch, and of a folder with no graph that it is not indexed', async () => {
  const { db } = setup({
    projects: { p1: ['/work/api', { path: '/work/api-wt', mode: 'worktree', sourcePath: '/work/api', branch: 'dev' }, { path: '/work/bare-wt', mode: 'worktree' }] },
    handlers: { list_projects: listed(), index_status: () => ({ status: 'ready' }) },
  });
  db.setSetting('knowledge:p1', { names: { '/work/api-wt': 'api-wt' }, indexed: { '/work/api-wt': true } });
  const status = await knowledge.status('p1');
  const byPath = Object.fromEntries(status.folders.map((f) => [f.path, f]));
  assert.deepEqual([byPath['/work/api'].sourcePath, byPath['/work/api'].branch], [null, null]);
  assert.deepEqual([byPath['/work/api-wt'].sourcePath, byPath['/work/api-wt'].branch], ['/work/api', 'dev']);
  assert.deepEqual([byPath['/work/bare-wt'].sourcePath, byPath['/work/bare-wt'].branch], [null, null]);
  assert.equal(byPath['/work/api-wt'].indexed, false);
  assert.deepEqual(knowledge.settingsFor('p1').indexed, {}, 'a graph that was deleted outside the app is not kept as indexed');
  assert.equal(status.error, null);
});

test('the status says why CBM could not be asked', async () => {
  setup({
    handlers: {
      list_projects: () => {
        throw new Error('CBM is not answering');
      },
    },
  });
  const status = await knowledge.status('p1');
  assert.equal(status.error, 'CBM is not answering');
  assert.deepEqual(
    status.folders.map((f) => f.indexed),
    [false, false],
  );
});

test('graphs inside folders of the tab are listed under the innermost folder that holds them', async () => {
  const handlers = {
    list_projects: listed({ name: 'deep', root_path: '/w/app/sub/deep' }, { name: 'alone', root_path: '/w/app/tool' }, { name: 'outside', root_path: '/else/where' }, { name: 'bad name!', root_path: '/w/app/x' }, { name: 'norootpath' }),
    index_status: () => ({}),
  };
  setup({ projects: { p1: ['/w/app', '/w/app/sub'], p2: ['/w/app/sub', '/w/app'] }, handlers });
  for (const projectId of ['p1', 'p2']) {
    const status = await knowledge.status(projectId);
    const inner = Object.fromEntries(status.folders.map((f) => [f.path, f.inner.map((g) => [g.name, g.rel])]));
    assert.deepEqual(inner, { '/w/app': [['alone', 'tool']], '/w/app/sub': [['deep', 'deep']] }, projectId);
  }
});

test('an inner graph is deleted by its name, and only when it is one inside the folder', async () => {
  const { client } = setup({
    projects: { p1: ['/w/app'] },
    handlers: { list_projects: listed({ name: 'deep', root_path: '/w/app/deep' }), delete_project: () => ({ ok: true }) },
  });
  await assert.rejects(knowledge.deleteInnerGraph('p1', '/w/app', 'other'), /not one inside this folder/);
  assert.deepEqual(await knowledge.deleteInnerGraph('p1', '/w/app', 'deep'), { ok: true, deleted: 'deep' });
  assert.deepEqual(client.calls.at(-1), { tool: 'delete_project', args: { project: 'deep' }, options: undefined });
  const bare = setup({ projects: { p1: ['/w/app'] }, handlers: { list_projects: listed() } });
  await assert.rejects(knowledge.deleteInnerGraph('p1', '/w/app', 'deep'), /not one inside this folder/);
  assert.equal(bare.client.calls.length, 1);
});

// --- asking the graph ---

test('a call without arguments, or with arguments that hold no query, goes to CBM with the room it needs', async () => {
  const { db, client } = setup({ handlers: { search_graph: () => ({ rows: [] }), query_graph: () => ({ rows: [] }) } });
  db.setSetting('knowledge:p1', { names: { '/work/api': 'api' } });
  await knowledge.query('p1', '/work/api', 'search_graph');
  await knowledge.query('p1', '/work/api', 'search_graph', null);
  await knowledge.query('p1', '/work/api', 'query_graph', { limit: 5 });
  await knowledge.query('p1', '/work/api', 'query_graph', { query: 'MATCH (n) RETURN n' });
  assert.deepEqual(
    client.calls.map((c) => c.args),
    [
      { max_output_tokens: 120000, project: 'api' },
      { max_output_tokens: 120000, project: 'api' },
      { max_output_tokens: 120000, limit: 5, project: 'api' },
      { max_output_tokens: 120000, query: 'MATCH (n) RETURN n', project: 'api' },
    ],
  );
});

test('compare passes its limits, and the limits stay inside what CBM takes', async () => {
  const { db, client } = setup({ handlers: { compare_graphs: () => ({ ok: true }) } });
  db.setSetting('knowledge:p1', { names: { '/work/api': 'api', '/work/web': 'web' } });
  await knowledge.compare('p1', '/work/api', '/work/web');
  await knowledge.compare('p1', '/work/api', '/work/web', { limit: 5000, scan_limit: 0 });
  await knowledge.compare('p1', '/work/api', '/work/web', { limit: 7, scan_limit: 99_999_999, other: 1 });
  assert.deepEqual(
    client.calls.map((c) => c.args),
    [
      { base_project: 'api', target_project: 'web' },
      { limit: 1000, scan_limit: 1, base_project: 'api', target_project: 'web' },
      { limit: 7, scan_limit: 10_000_000, base_project: 'api', target_project: 'web' },
    ],
  );
});

test('a prompt gets its default question or change, its text cut, and a branch only when one is asked', async () => {
  const { db, client } = setup();
  db.setSetting('knowledge:p1', { names: { '/work/api': 'api' } });
  await knowledge.prompt('p1', '/work/api', 'explore_codebase');
  await knowledge.prompt('p1', '/work/api', 'explore_codebase', null);
  await knowledge.prompt('p1', '/work/api', 'explore_codebase', { question: 'q'.repeat(3000) });
  await knowledge.prompt('p1', '/work/api', 'review_change_impact', { change: 'the login', base_branch: 'main' });
  await knowledge.prompt('p1', '/work/api', 'review_change_impact', { change: '' });
  assert.deepEqual(
    client.prompts.map((p) => p.args),
    [
      { project: 'api', question: 'Give me an overview of this codebase.' },
      { project: 'api', question: 'Give me an overview of this codebase.' },
      { project: 'api', question: 'q'.repeat(2000) },
      { project: 'api', change: 'the login', base_branch: 'main' },
      { project: 'api', change: 'the uncommitted changes' },
    ],
  );
  await assert.rejects(knowledge.prompt('p1', '/work/api', 'other'), /Unknown prompt/);
});
