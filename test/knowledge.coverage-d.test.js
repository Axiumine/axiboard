// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// knowledge.ts, the repositories inside a folder (submodules, checkouts,
// clones: where each one's code is), and the "Code graph" section the agents
// read in the project's managed block.
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { knowledge, setup } = require('../testing/knowledge-rig');

const isRoot = process.getuid?.() === 0;
const roots = [];
afterEach(() => {
  for (const dir of roots.splice(0)) {
    try {
      fs.chmodSync(dir, 0o700);
    } catch {
      /* the folder is gone already */
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const write = (file, text = '') => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

/** The folder `app` with a repository of each kind inside it. */
function layout() {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-d-')));
  roots.push(base);
  const app = path.join(base, 'app');
  const elsewhere = path.join(base, 'elsewhere');
  fs.mkdirSync(path.join(app, '.git'), { recursive: true });
  fs.mkdirSync(elsewhere);
  write(path.join(app, '.gitmodules'), '');
  write(path.join(app, 'libs', 'sub', '.git'), 'gitdir: ../../.git/modules/sub\n');
  write(path.join(app, '.tools', 'sub2', '.git'), 'gitdir: ../../.git/modules/sub2\n');
  write(path.join(app, 'ext', 'co', '.git'), `gitdir: ${path.join(elsewhere, '.git', 'worktrees', 'co')}\n`);
  write(path.join(app, 'wt', '.git'), `gitdir: ${path.join(app, '.git', 'worktrees', 'wt')}\n`);
  write(path.join(app, 'wt2', '.git'), `gitdir: ${path.join(app, '.git')}\n`);
  write(path.join(app, 'odd', '.git'), 'nothing here\n');
  fs.mkdirSync(path.join(app, 'tools', 'cl', '.git'), { recursive: true });
  fs.mkdirSync(path.join(app, 'libs', 'uninit'), { recursive: true });
  fs.mkdirSync(path.join(app, '.cache', 'x', '.git'), { recursive: true });
  fs.mkdirSync(path.join(app, 'node_modules', 'x', '.git'), { recursive: true });
  fs.mkdirSync(path.join(app, 'a', 'b', 'c', 'd', 'deep', '.git'), { recursive: true });
  fs.symlinkSync(elsewhere, path.join(app, 'link'));
  return { base, app, elsewhere };
}

const SUBMODULES = ['submodule.sub.path\nlibs/sub', 'submodule.u.path\nlibs/uninit', 'submodule.h.path\n.tools/sub2', 'submodule.m.path\nlibs/missing-sub/', 'submodule.bad.path\n../escape', 'submodule.abs.path\n/abs/path', 'junk without a newline', ''].join('\0');

const gitFor = (answers) => async (cwd, args) => (args[0] in answers ? answers[args[0]] : null);

test('the repositories inside a folder: submodules, checkouts and clones, but not its own worktrees, links or what no tool reads', async () => {
  const { app } = layout();
  setup({
    projects: { p1: [app] },
    handlers: { check_index_coverage: () => ({ scopes: [] }) },
    over: { runGit: gitFor({ 'rev-parse': '.git\n', config: SUBMODULES }) },
  });
  const found = await knowledge.findModules(app);
  assert.deepEqual(found, {
    limited: false,
    modules: [
      { rel: '.tools/sub2', kind: 'submodule' },
      { rel: 'ext/co', kind: 'checkout' },
      { rel: 'libs/sub', kind: 'submodule' },
      { rel: 'libs/uninit', kind: 'submodule' },
      { rel: 'odd', kind: 'clone' },
      { rel: 'tools/cl', kind: 'clone' },
    ],
  });
});

test("a git that knows no submodules and no common dir cannot tell the worktrees of the folder's own repository: they are checkouts", async () => {
  const { app } = layout();
  setup({ projects: { p1: [app] }, over: { runGit: gitFor({}) } });
  const found = (await knowledge.findModules(app)).modules.map((m) => [m.rel, m.kind]);
  assert.deepEqual(found, [
    ['ext/co', 'checkout'],
    ['libs/sub', 'checkout'],
    ['odd', 'clone'],
    ['tools/cl', 'clone'],
    ['wt', 'checkout'],
    ['wt2', 'checkout'],
  ]);
  if (!isRoot) {
    const locked = path.join(app, 'locked');
    fs.mkdirSync(locked);
    fs.chmodSync(path.join(app, 'odd', '.git'), 0o000);
    fs.chmodSync(locked, 0o000);
    try {
      const again = (await knowledge.findModules(app)).modules.map((m) => [m.rel, m.kind]);
      assert.deepEqual(
        again.filter(([rel]) => rel === 'odd' || rel === 'locked'),
        [['odd', 'clone']],
      );
    } finally {
      fs.chmodSync(locked, 0o700);
      fs.chmodSync(path.join(app, 'odd', '.git'), 0o600);
    }
  }
});

test('a folder that is not a repository has the submodules of nobody, and one with more than a hundred repositories is cut short', async () => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-d-')));
  roots.push(base);
  for (let i = 0; i < 105; i++) fs.mkdirSync(path.join(base, `clone-${String(i).padStart(3, '0')}`, '.git'), { recursive: true });
  write(path.join(base, '.gitmodules'), '');
  const asked = [];
  setup({
    projects: { p1: [base] },
    over: {
      runGit: async (cwd, args) => {
        asked.push(args[0]);
        return null;
      },
    },
  });
  const found = await knowledge.findModules(base);
  assert.equal(found.limited, true);
  assert.equal(found.modules.length, 100);
  assert.deepEqual(asked, [], 'a folder without .git asks git nothing');
});

test("a folder's repositories say where their code is: in its graph, in a graph of their own, left out, or not known yet", async () => {
  const { app } = layout();
  const coverage = {
    scopes: [
      { requested_scope: 'libs/sub', entries: [{ kind: 'not_indexed_dir', path: 'libs/sub/' }] },
      { scope: 'ext/co', entries: [{ kind: 'unparsed', path: 'ext/co/a.c' }, { kind: 'unparsed', path: 'ext/co/.git/' }, { kind: 'unparsed', path: 'ext/co/.git' }, null, { kind: 'unparsed' }] },
      // (the entry without a path is a gap too: only a .git is not one)
      { requested_scope: '.tools/sub2', entries: 'none' },
      { requested_scope: 'libs/uninit', entries: [{ kind: 'not_indexed_dir' }] },
      { requested_scope: 'not/asked', entries: [] },
    ],
  };
  const { db, client } = setup({
    projects: { p1: [app], p2: [path.join(app, 'tools', 'cl'), path.join(app, 'odd')] },
    handlers: { check_index_coverage: () => coverage },
    over: { runGit: gitFor({ 'rev-parse': '.git', config: SUBMODULES }) },
  });
  db.setSetting('knowledge:p1', { names: { [app]: 'app' }, indexed: { [app]: true } });
  db.setSetting('knowledge:p2', { names: { [path.join(app, 'tools', 'cl')]: 'cl-graph' }, indexed: { [path.join(app, 'tools', 'cl')]: true, [path.join(app, 'odd')]: true } });
  const result = await knowledge.modules('p1', app);
  const byRel = Object.fromEntries(result.modules.map((m) => [m.rel, [m.state, m.attached, m.gaps, m.graph]]));
  assert.deepEqual(byRel, {
    '.tools/sub2': ['in', false, 0, 'app'],
    'ext/co': ['in', false, 2, 'app'],
    'libs/sub': ['out', false, 0, null],
    'libs/uninit': ['in', false, 1, 'app'],
    odd: ['own', true, 0, null],
    'tools/cl': ['own', true, 0, 'cl-graph'],
  });
  assert.deepEqual(
    client.calls.map((c) => c.args.scopes),
    [['.tools/sub2', 'ext/co', 'libs/sub', 'libs/uninit']],
  );
  // The graph is not there yet: nothing is asked of CBM, and the answer says so.
  db.setSetting('knowledge:p1', {});
  const before = client.calls.length;
  const unknown = await knowledge.modules('p1', app);
  assert.deepEqual(
    unknown.modules.filter((m) => m.state === 'in' || m.state === 'out'),
    [],
  );
  assert.equal(unknown.modules.find((m) => m.rel === 'ext/co').state, 'unknown');
  assert.equal(client.calls.length, before);
});

test('the repositories are asked of CBM 32 at a time, and a chunk CBM does not answer is left as it was', async () => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-d-')));
  roots.push(base);
  for (let i = 0; i < 70; i++) fs.mkdirSync(path.join(base, `r${String(i).padStart(2, '0')}`, '.git'), { recursive: true });
  const chunks = [];
  const { db } = setup({
    projects: { p1: [base] },
    handlers: {
      check_index_coverage: (args) => {
        chunks.push(args.scopes.length);
        if (chunks.length === 2) throw new Error('CBM is busy');
        return { scopes: 'none' };
      },
    },
    over: { runGit: gitFor({}) },
  });
  db.setSetting('knowledge:p1', { names: { [base]: 'base' }, indexed: { [base]: true } });
  const result = await knowledge.modules('p1', base);
  assert.deepEqual(chunks, [32, 32, 6]);
  assert.equal(
    result.modules.every((m) => m.state === 'in' && m.gaps === 0),
    true,
  );
});

// --- the section the agents read ---

test('the code graph section of a project names its folders, worktrees and the repositories inside them', async () => {
  const { app, base } = layout();
  const wt = path.join(base, 'app-wt');
  const wt2 = path.join(base, 'app-wt2');
  const root = path.join(base, 'proj');
  fs.mkdirSync(wt);
  fs.mkdirSync(wt2);
  fs.mkdirSync(root);
  const tools = path.join(app, 'tools', 'cl');
  const { db } = setup({
    projects: {
      p1: [app, { path: wt, mode: 'worktree', sourcePath: app, branch: 'dev' }, { path: wt2, mode: 'worktree', sourcePath: null, branch: null }],
      p2: [tools, path.join(app, 'odd')],
    },
    projectExtra: { p1: { root } },
    handlers: { check_index_coverage: () => ({ scopes: [{ requested_scope: 'libs/sub', entries: [{ kind: 'not_indexed_dir', path: 'libs/sub' }] }] }) },
    over: { runGit: gitFor({ 'rev-parse': '.git', config: SUBMODULES }) },
  });
  const named = { [app]: 'app', [wt]: 'app-wt', [wt2]: 'app-wt2', [root]: 'proj' };
  db.setSetting('knowledge:p1', { enabled: true, names: named, indexed: Object.fromEntries(Object.keys(named).map((p) => [p, true])) });
  db.setSetting('knowledge:p2', { names: { [tools]: 'cl-graph' }, indexed: { [tools]: true, [path.join(app, 'odd')]: true } });
  // Read before the app has a graph: its repositories are not known yet.
  db.setSetting('knowledge:p1', { enabled: true, names: named, indexed: {} });
  await knowledge.modules('p1', app);
  db.setSetting('knowledge:p1', { enabled: true, names: named, indexed: Object.fromEntries(Object.keys(named).map((p) => [p, true])) });
  const section = knowledge.briefSection('p1');
  assert.match(section, /^## Code graph \(codebase-memory-mcp\)\n/);
  assert.ok(section.includes(`| \`${wt}\` (worktree of \`${app}\`, branch \`dev\`) | \`app-wt\` |`));
  assert.ok(section.includes(`| \`${wt2}\` (worktree) | \`app-wt2\` |`));
  assert.ok(section.includes(`| \`${root}\` (project folder: plans, notes, tools) | \`proj\` |`));
  assert.ok(section.includes(`(submodule inside \`app\`) | not indexed yet |`));
  assert.ok(section.includes(`(checkout of another repository inside \`app\`) | not indexed yet |`));
  assert.ok(section.includes(`(repository inside \`app\`) | a graph of its own |`));
  assert.ok(section.includes(`(repository inside \`app\`) | \`cl-graph\` (a graph of its own) |`));
  assert.ok(section.includes('A worktree has a graph of its own'));
});

test('the section says how to search, and what an answer of the tools does not prove', async () => {
  const { app } = layout();
  const { db } = setup({ projects: { p1: [app] } });
  db.setSetting('knowledge:p1', { enabled: true, names: { [app]: 'app' }, indexed: { [app]: true } });
  const section = knowledge.briefSection('p1');
  assert.match(section, /For a known name, pass `name_pattern` \(`"\^parseConfig\$"`\) and no `query`/);
  // A full path or the folder's name matches nothing: the tool compares it with paths inside the graph.
  assert.match(section, /for a topic, pass `query` with a `file_pattern` for one subfolder, relative to the graph's root \(`"src\/api\/\*"`\), and a low `limit`/);
  assert.match(section, /No callers is not proof: confirm with `search_code`, as a function can be called through an object passed in/);
  assert.match(section, /`check_index_coverage` on the files the answer relies on, a few per call/);
  assert.match(section, /`detect_changes` what a change reaches, before a commit and after you change a signature/);
});

test('the section names where each repository inside a folder is: in its graph, left out, or the same row', async () => {
  const { app } = layout();
  const { db } = setup({
    projects: { p1: [app] },
    handlers: { check_index_coverage: () => ({ scopes: [{ requested_scope: 'libs/sub', entries: [{ kind: 'not_indexed_dir', path: 'libs/sub' }] }] }) },
    over: { runGit: gitFor({ 'rev-parse': '.git', config: SUBMODULES }) },
  });
  db.setSetting('knowledge:p1', { enabled: true, names: { [app]: 'app' }, indexed: { [app]: true } });
  await knowledge.modules('p1', app);
  const section = knowledge.briefSection('p1');
  assert.ok(section.includes('(submodule inside `app`) | not indexed: read its files directly |'));
  assert.ok(section.includes('(submodule inside `app`) | in `app` |'));
  assert.ok(section.includes('(checkout of another repository inside `app`) | in `app` |'));
  // A project with the graph off, or with nothing indexed, has no section.
  db.setSetting('knowledge:p1', { enabled: false, names: { [app]: 'app' }, indexed: { [app]: true } });
  assert.equal(knowledge.briefSection('p1'), '');
  db.setSetting('knowledge:p1', { enabled: true });
  assert.equal(knowledge.briefSection('p1'), '');
});

test('a repository that is a folder of the project too is a row of the table already, and the links are told with the folders that failed', async () => {
  const { app, base } = layout();
  const other = path.join(base, 'other');
  fs.mkdirSync(other);
  const inner = path.join(app, 'tools', 'cl');
  const { db } = setup({
    projects: { p1: [app, other, inner] },
    handlers: { check_index_coverage: () => ({ scopes: [] }) },
    over: { runGit: gitFor({ 'rev-parse': '.git', config: '' }) },
  });
  const names = { [app]: 'app', [other]: 'other', [inner]: 'cl' };
  db.setSetting('knowledge:p1', { enabled: true, names, indexed: { [app]: true, [other]: true, [inner]: true } });
  db.setSetting('knowledge-link-errors:p1', { [other]: 'timed out', '/not/in/the/project': 'x' });
  await knowledge.modules('p1', app);
  const section = knowledge.briefSection('p1');
  assert.equal(section.includes('inside `app`) |'), true, 'the other repositories are listed');
  assert.equal(section.split('\n').filter((line) => line.includes(`\`${inner}\``)).length, 1, "the folder's own row, once");
  assert.ok(section.includes('The folders are linked with each other'));
  assert.ok(section.includes(`The last link could not read \`${other}\``));
});
