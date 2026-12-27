// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// knowledge.ts: repositories inside a folder, graphs of subfolders, the brief as a routing table and its check.
const srcPaths = require('../testing/paths');
const { quiet, tmp, fakeDb, fakeProjects, cbmWorld, fakeLocator, setup, settingsWith, git, repo } = require('./helpers/knowledge-scope-rig');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const knowledge = require(srcPaths.file('knowledge'));

// --- Repositories inside a folder ---

test('repositories inside a folder: submodules, clones and checkouts of other repositories, not its own worktrees', async (t) => {
  const root = tmp();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const libSource = repo(path.join(root, 'lib-source'), { 'lib.js': 'module.exports = 2;\n' });
  const other = repo(path.join(root, 'other'), { 'o.js': '1;\n' });
  const parent = repo(path.join(root, 'parent'), { 'main.js': '1;\n', '.gitignore': 'vendor-tool/\n' });
  git(parent, 'submodule', 'add', '-q', libSource, 'libs/shared lib');
  git(parent, 'commit', '-qm', 'submodule');
  repo(path.join(parent, 'tools', 'cloned'));
  repo(path.join(parent, 'vendor-tool'));
  git(parent, 'worktree', 'add', '-q', path.join(parent, '.claude', 'worktrees', 'feature'), '-b', 'feature');
  git(other, 'worktree', 'add', '-q', path.join(parent, 'checkouts', 'other-wt'), '-b', 'wt');
  fs.mkdirSync(path.join(parent, 'node_modules', 'pkg'), { recursive: true });
  fs.mkdirSync(path.join(parent, 'node_modules', 'pkg', '.git'));
  const db = fakeDb();
  db.addProject('p1', { folders: [parent] });
  knowledge.init({ db, log: quiet, projects: fakeProjects(db), client: cbmWorld().client, locator: fakeLocator, emit() {}, now: () => 1000 });
  const { modules, limited } = await knowledge.findModules(parent);
  assert.equal(limited, false);
  assert.deepEqual(modules, [
    { rel: 'checkouts/other-wt', kind: 'checkout' },
    { rel: 'libs/shared lib', kind: 'submodule' },
    { rel: 'tools/cloned', kind: 'clone' },
    { rel: 'vendor-tool', kind: 'clone' },
  ]);
});

// --- Graphs CBM made of subfolders ---

test('a graph CBM made of a subfolder is named in the status, and only such a graph can be deleted from the tab', async () => {
  const db = fakeDb();
  db.addProject('p1', { root: '/work/ax/p1', folders: ['/work/api'] });
  const { client, world } = cbmWorld({
    graphs: [
      { name: 'api', root_path: '/work/api' },
      { name: 'work-api-backend', root_path: '/work/api/backend' },
      { name: 'work-ax-p1-tools-x', root_path: '/work/ax/p1/tools/x' },
      { name: 'elsewhere', root_path: '/work/other' },
    ],
  });
  setup({ db, client });
  const st = await knowledge.status('p1');
  const byPath = Object.fromEntries(st.folders.map((f) => [f.path, f.inner.map((g) => [g.name, g.rel])]));
  assert.deepEqual(byPath['/work/api'], [['work-api-backend', 'backend']]);
  assert.deepEqual(byPath['/work/ax/p1'], [['work-ax-p1-tools-x', 'tools/x']]);
  await assert.rejects(knowledge.deleteInnerGraph('p1', '/work/api', 'elsewhere'), /not one inside this folder/);
  await assert.rejects(knowledge.deleteInnerGraph('p1', '/work/api', 'api'), /not one inside this folder/);
  await knowledge.deleteInnerGraph('p1', '/work/api', 'work-api-backend');
  assert.deepEqual(world.graphs.map((g) => g.name).sort(), ['api', 'elsewhere', 'work-ax-p1-tools-x']);
});

// --- The brief ---

test('the brief is a routing table: the project folder, a file to its innermost folder, and how to read without opening files at random', async () => {
  const db = fakeDb();
  db.addProject('p1', { root: '/work/ax/p1', folders: ['/work/api', { path: '/work/ax/p1/repos/api-wt', mode: 'worktree', sourcePath: '/work/api', branch: 'feat' }] });
  const { client } = cbmWorld();
  setup({ db, client });
  settingsWith(db, 'p1', { enabled: true });
  for (const f of ['/work/ax/p1', '/work/api', '/work/ax/p1/repos/api-wt']) await knowledge.index('p1', f, { wait: true, kind: 'refresh' });
  const brief = knowledge.briefSection('p1');
  assert.match(brief, /\| `\/work\/ax\/p1` \(project folder: plans, notes, tools\) \| `work-ax-p1` \|/);
  assert.match(brief, /\| `\/work\/api` \| `api` \|/);
  assert.match(brief, /the one of the innermost folder of this table that holds it/);
  assert.match(brief, /Pass that graph's name as `project` to every CBM tool/);
  assert.match(brief, /1\. `search_graph`.*\n2\. `trace_path`.*\n3\. `get_code_snippet`.*\n4\. `check_index_coverage`/);
  assert.match(brief, /A symbol another folder defines is in that folder's graph, not missing from yours/);
  assert.match(brief, /for a symbol whose folder you do not know, in each code folder's graph of the table/);
  assert.match(brief, /A call from one folder into another's code .* is not an edge of either graph: find its callers with `search_code`/);
  assert.match(brief, /Sessions start in the project folder, so CBM's own hints .* point at `work-ax-p1`: that graph holds plans, notes and tools, not the code. Look for code in the other graphs of this table first\./);
  assert.match(brief, /Grep, glob or read whole files only for what the graphs cannot answer/);
  assert.match(brief, /A worktree has a graph of its own/);
});

test('the routing check reads the brief the way the agents do', async (t) => {
  const { parseTable } = require('../scripts/knowledge-routing-check');
  const root = tmp();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const parent = path.join(root, 'parent');
  for (const d of ['in-repo', 'ignored']) fs.mkdirSync(path.join(parent, d, '.git'), { recursive: true });
  const db = fakeDb();
  db.addProject('p1', { root: path.join(root, 'ax'), folders: [parent] });
  const coverage = (args) => ({ scopes: args.scopes.map((scope) => (scope === 'ignored' ? { requested_scope: scope, total: 1, entries: [{ path: 'ignored', kind: 'not_indexed_dir' }] } : { requested_scope: scope, total: 0, entries: [] })) });
  const { client } = cbmWorld({ coverage });
  setup({ db, client });
  settingsWith(db, 'p1', { enabled: true });
  await knowledge.index('p1', path.join(root, 'ax'), { wait: true });
  await knowledge.index('p1', parent, { wait: true });
  await knowledge.modules('p1', parent);
  const { graphs, modules } = parseTable(knowledge.briefSection('p1'));
  const names = knowledge.settingsFor('p1').names;
  assert.deepEqual(
    graphs.map((g) => [g.folder, g.name]),
    [
      [path.join(root, 'ax'), names[path.join(root, 'ax')]],
      [parent, names[parent]],
    ],
  );
  assert.deepEqual(
    modules.map((m) => [m.path, m.where, m.graph]),
    [
      [path.join(parent, 'ignored'), 'out', null],
      [path.join(parent, 'in-repo'), 'in', names[parent]],
    ],
  );
});
