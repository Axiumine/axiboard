// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// worktrees.ts: merged, attached and linked worktrees, the settings, copies, and what changed in a worktree.
const srcPaths = require('../testing/paths');
const { skip, gitIn, makeRepo, commitIn, setup, byName } = require('./helpers/worktrees-rig');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const projects = require(srcPaths.file('projects'));
const worktrees = require(srcPaths.file('worktrees'));
const git = require(srcPaths.file('git'));

test('attach and detach a worktree, including the main one, without touching the folder', { skip }, async () => {
  const t = await setup();
  try {
    const claude = path.join(t.app, '.claude', 'worktrees', 'c1');
    gitIn(t.app, 'worktree', 'add', '-q', '-b', 'c1', claude);
    const attached = await worktrees.attachToProject(t.projectId, claude);
    assert.equal(attached.ok, true, attached.error);
    let rows = t.db.listProjectFolders(t.projectId);
    assert.ok(rows.some((f) => f.path === claude && f.mode === 'worktree' && f.sourcePath === t.app && f.branch === 'c1'));
    const listed = byName(await worktrees.listProjectWorktrees(t.projectId))
      .get('app')
      .worktrees.find((item) => item.path === claude);
    assert.equal(listed.kind, 'axiboard', "an attached worktree is the project's");
    assert.equal(listed.attached, true);

    assert.equal((await worktrees.attachToProject(t.projectId, t.app)).ok, true);
    rows = t.db.listProjectFolders(t.projectId);
    assert.ok(rows.some((f) => f.path === t.app && f.mode === 'in-place'));

    assert.equal((await worktrees.detachFromProject(t.projectId, claude)).ok, true);
    assert.ok(fs.existsSync(claude), 'the folder stays');
    assert.ok(!t.db.listProjectFolders(t.projectId).some((f) => f.path === claude));
  } finally {
    t.cleanup();
  }
});

test('the project folder, once a repository of its own, is the tab\'s first repository, "project", never attached or removed from here', { skip }, async () => {
  const t = await setup();
  try {
    let names = (await worktrees.listProjectWorktrees(t.projectId)).repositories.map((repo) => repo.name);
    assert.deepEqual(names, ['app', 'lib'], 'not a repository yet: not listed');

    makeRepo(t.project.root);
    const result = await worktrees.listProjectWorktrees(t.projectId);
    names = result.repositories.map((repo) => repo.name);
    assert.deepEqual(names, ['project', 'app', 'lib'], 'first, then the others by name');
    const own = result.repositories[0];
    assert.equal(own.project, true);
    assert.equal(own.mainPath, t.project.root);
    assert.deepEqual(own.attachedFolders, [t.project.root], 'its tab carries the path History and Pull Requests use');
    const main = own.worktrees[0];
    assert.equal(main.projectFolder, true);
    assert.equal(main.attached, false);
    assert.equal(result.repositories[1].worktrees[0].projectFolder, false);

    // Attach is refused; detach does nothing; the folder is never changed from here.
    assert.match((await worktrees.attachToProject(t.projectId, t.project.root)).error, /part of the project already/);
    assert.ok(!t.db.listProjectFolders(t.projectId).some((f) => f.path === t.project.root));
    assert.equal((await worktrees.detachFromProject(t.projectId, t.project.root)).ok, true);
    assert.ok(fs.existsSync(t.project.root));
    await assert.rejects(worktrees.removeWorktree(t.projectId, t.project.root), /main worktree|project folder/);

    // Its worktrees are the project's repository's: one made from the tab is listed under it.
    const extra = path.join(t.base, 'extra-wt');
    gitIn(t.project.root, 'worktree', 'add', '-q', '-b', 'side', extra);
    const again = (await worktrees.listProjectWorktrees(t.projectId)).repositories[0];
    assert.deepEqual(again.worktrees.map((w) => w.path).sort(), [extra, t.project.root].sort());
    const context = await worktrees.requireProjectRepository(t.projectId, extra);
    assert.equal(context.mainPath, t.project.root);
  } finally {
    t.cleanup();
  }
});

test('a linked worktree as the project folder cannot be moved or removed from the tab', { skip }, async () => {
  const t = await setup();
  try {
    // The project folder made a worktree of an attached repository (a .git file).
    fs.rmSync(t.project.root, { recursive: true, force: true });
    gitIn(t.app, 'worktree', 'add', '-q', '-b', 'proj', t.project.root);
    const app = (await worktrees.listProjectWorktrees(t.projectId)).repositories.find((repo) => repo.name === 'app');
    assert.ok(app, 'grouped with the repository it is a worktree of, under that name');
    assert.equal(app.worktrees.find((w) => w.path === t.project.root).projectFolder, true);
    await assert.rejects(worktrees.removeWorktree(t.projectId, t.project.root), /project folder/);
    await assert.rejects(worktrees.moveWorktree(t.projectId, t.project.root, path.join(t.base, 'moved')), /project folder/);
    assert.ok(fs.existsSync(t.project.root));
  } finally {
    t.cleanup();
  }
});

test('runPostCreate runs the command in the worktree with its branch in the environment', { skip }, async () => {
  const t = await setup();
  try {
    const made = await worktrees.createWorktree(t.projectId, { repoPath: t.app, mode: 'new', branch: 'setup' });
    assert.equal((await worktrees.runPostCreate(t.projectId, made.worktree.path)).skipped, true);
    worktrees.setSettings(t.projectId, { postCreateCmd: 'printf "%s" "$AXIBOARD_BRANCH" > .setup && echo ready' });
    const ran = await worktrees.runPostCreate(t.projectId, made.worktree.path);
    assert.equal(ran.ok, true, ran.error);
    assert.equal(ran.output, 'ready');
    assert.equal(fs.readFileSync(path.join(made.worktree.path, '.setup'), 'utf8'), 'setup');
    worktrees.setSettings(t.projectId, { postCreateCmd: 'exit 7' });
    assert.match((await worktrees.runPostCreate(t.projectId, made.worktree.path)).error, /exited with code 7/);
  } finally {
    t.cleanup();
  }
});

test('runUserCommand stops a command that runs too long', { skip: process.platform === 'win32' && 'POSIX shell' }, async () => {
  const started = Date.now();
  const result = await worktrees.runUserCommand('sleep 5', os.tmpdir(), {}, { timeoutMs: 200 });
  assert.equal(result.ok, false);
  assert.equal(result.timedOut, true);
  assert.ok(Date.now() - started < 4000);
});

test('settings keep patterns inside the repository and fall back to the defaults', () => {
  const settings = worktrees.normalizeSettings({
    pathTemplate: '  ',
    copyPatterns: ['.env*', '/etc/passwd', '../secrets', 'C:/x', 'config\\local.json', '.env*'],
    copyIgnores: 'a\n\nb',
    postCreateCmd: '  npm install  ',
    startAfterCreate: 'rocket',
    sortOrder: 'nameDesc',
    collapsedGroups: ['x', 3],
  });
  assert.equal(settings.pathTemplate, worktrees.DEFAULT_PATH_TEMPLATE);
  assert.deepEqual(settings.copyPatterns, ['.env*', 'config/local.json']);
  assert.deepEqual(settings.copyIgnores, ['a', 'b']);
  assert.equal(settings.postCreateCmd, 'npm install');
  assert.equal(settings.startAfterCreate, 'none');
  assert.equal(settings.sortOrder, 'nameDesc');
  assert.deepEqual(settings.collapsedGroups, ['x']);
});

test("path templates use the extension's variables", () => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-tpl-')));
  try {
    const mainPath = path.join(base, 'repo');
    const opts = { mainPath, ref: 'feat/a b', projectRoot: path.join(base, 'proj') };
    assert.equal(worktrees.refFolderName('feat/a b'), 'feat-a-b');
    assert.equal(worktrees.suggestPathFor(worktrees.DEFAULT_PATH_TEMPLATE, opts), path.join(base, 'repo.worktrees', 'feat-a-b'));
    assert.equal(worktrees.suggestPathFor('$BASE_ROOT/wt/$BASE_NAME$INDEX', opts), path.join(base, 'wt', 'repo1'));
    fs.mkdirSync(path.join(base, 'wt', 'repo1'), { recursive: true });
    assert.equal(worktrees.suggestPathFor('$BASE_ROOT/wt/$BASE_NAME$INDEX', opts), path.join(base, 'wt', 'repo2'));
    assert.equal(worktrees.suggestPathFor('$PROJECT_ROOT/.repos/$REF_NAME-$BASE_NAME', opts), path.join(base, 'proj', '.repos', 'feat-a-b-repo'));
    assert.equal(worktrees.suggestPathFor('trees/$REF_NAME', opts), path.join(base, 'trees', 'feat-a-b'), "relative to the repository's parent");
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('merged worktrees: a branch merged after real work is not taken for a fresh one', { skip }, async () => {
  const t = await setup();
  try {
    const landed = (await worktrees.createWorktree(t.projectId, { repoPath: t.app, mode: 'new', branch: 'landed' })).worktree.path;
    commitIn(landed, 'feature.txt', 'feature\n');
    gitIn(t.app, 'merge', '-q', '--ff-only', 'landed');
    const result = await worktrees.mergedWorktrees(t.projectId, t.app, 'main');
    const row = result.worktrees.find((item) => item.branch === 'landed');
    assert.equal(row.eligible, true);
    assert.equal(row.fresh, false, 'at the tip of main, but with a commit of its own');
  } finally {
    t.cleanup();
  }
});

test('removing a missing worktree keeps the records of other missing ones', { skip }, async () => {
  const t = await setup();
  try {
    const a = (await worktrees.createWorktree(t.projectId, { repoPath: t.app, mode: 'new', branch: 'gone-a' })).worktree.path;
    const b = (await worktrees.createWorktree(t.projectId, { repoPath: t.app, mode: 'new', branch: 'away-b' })).worktree.path;
    fs.rmSync(a, { recursive: true, force: true });
    const away = path.join(t.base, 'unplugged-drive');
    fs.renameSync(b, away); // moved by hand: git cannot see it until repaired
    const removed = await worktrees.removeWorktree(t.projectId, a);
    assert.equal(removed.ok, true, removed.error);
    const paths = (await git.worktreeList(t.app)).map((item) => item.path);
    assert.ok(!paths.includes(a), 'its record is gone');
    assert.ok(paths.includes(b), 'the other missing worktree keeps its record');
    assert.equal((await worktrees.repairWorktrees(t.projectId, t.app, [away])).ok, true, 'and can still be repaired');
  } finally {
    t.cleanup();
  }
});

test("a symlinked attached folder is matched to git's real path", { skip: skip || (process.platform === 'win32' && 'symlinks') }, async () => {
  const t = await setup();
  try {
    const link = path.join(t.base, 'app-link');
    fs.symlinkSync(t.app, link);
    const other = await projects.createProject({ name: 'Linked', folders: [{ path: link, mode: 'in-place' }] });
    const listed = await worktrees.listProjectWorktrees(other.project.id);
    const main = listed.repositories[0].worktrees[0];
    assert.equal(main.path, t.app);
    assert.equal(main.attached, true);
    assert.equal(main.attachedPath, link);
    assert.equal((await worktrees.listProjectWorktrees(t.projectId)).repositories[0].worktrees[0].attachedPath, null);
  } finally {
    t.cleanup();
  }
});

test('copying: ignores apply inside a folder copied whole, and links are copied as links', () => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-copy-')));
  try {
    const source = path.join(base, 'src');
    const target = path.join(base, 'dst');
    fs.mkdirSync(path.join(source, 'config'), { recursive: true });
    fs.mkdirSync(target);
    fs.writeFileSync(path.join(source, 'config', 'app.json'), '{}');
    // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- a made-up file of a temporary folder, with no key in it
    fs.writeFileSync(path.join(source, 'config', 'secret.key'), 'no');
    fs.writeFileSync(path.join(base, 'shared.env'), 'X=1');
    fs.symlinkSync(path.join(base, 'shared.env'), path.join(source, '.env'));
    const result = worktrees.copyMatchingFiles(source, target, ['config', '.env'], ['config/secret.key']);
    assert.deepEqual(result.copied, ['.env', 'config']);
    assert.ok(fs.existsSync(path.join(target, 'config', 'app.json')));
    // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- checks that a made-up file the ignore list names was not copied, with no key in it
    assert.ok(!fs.existsSync(path.join(target, 'config', 'secret.key')), 'ignored inside the copied folder');
    assert.equal(fs.readlinkSync(path.join(target, '.env')), path.join(base, 'shared.env'), 'the link itself, not its target');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('runUserCommand answers even when a command ignores SIGTERM or leaves a process behind', { skip: process.platform === 'win32' && 'POSIX shell' }, async () => {
  let started = Date.now();
  const stubborn = await worktrees.runUserCommand("trap '' TERM; sleep 30", os.tmpdir(), {}, { timeoutMs: 200 });
  assert.equal(stubborn.ok, false);
  assert.equal(stubborn.timedOut, true);
  assert.ok(Date.now() - started < 8000, 'killed after the grace period');

  started = Date.now();
  const background = await worktrees.runUserCommand('(sleep 5 &); echo started', os.tmpdir(), {}, { timeoutMs: 60_000 });
  assert.equal(background.ok, true);
  assert.equal(background.output, 'started');
  assert.ok(Date.now() - started < 3000, 'does not wait for the background process');
});

test('worktreeChanges lists uncommitted files and the commits no remote has, and diffs a file', { skip }, async () => {
  const t = await setup();
  try {
    // A remote the main branch is pushed to.
    const remote = path.join(t.base, 'remote.git');
    gitIn(t.base, 'init', '-q', '--bare', remote);
    gitIn(t.app, 'remote', 'add', 'origin', remote);
    gitIn(t.app, 'push', '-q', '-u', 'origin', 'main');

    // Clean and pushed: nothing to lose.
    const clean = await worktrees.worktreeChanges(t.projectId, t.app);
    assert.equal(clean.ok, true);
    assert.equal(clean.isMain, true);
    assert.equal(clean.changesTotal, 0);
    assert.equal(clean.unpushed.kind, 'upstream');
    assert.equal(clean.unpushed.base, 'origin/main');
    assert.equal(clean.unpushed.total, 0);

    // A new branch with two commits of its own and no upstream, plus local edits.
    const created = await worktrees.createWorktree(t.projectId, { repoPath: t.app, mode: 'new', branch: 'feat/x' });
    assert.equal(created.ok, true, created.error);
    const tree = created.worktree.path;
    commitIn(tree, 'one.txt', 'one\n');
    commitIn(tree, 'two.txt', 'two\nlines\n');
    fs.writeFileSync(path.join(tree, 'README.md'), '# hello\nmore\n');
    fs.writeFileSync(path.join(tree, 'scratch.txt'), 'wip\n');

    const result = await worktrees.worktreeChanges(t.projectId, tree);
    assert.equal(result.ok, true);
    assert.equal(result.branch, 'feat/x');
    assert.equal(result.isMain, false);
    assert.deepEqual(result.changes.map((c) => [c.path, c.status]).sort(), [
      ['README.md', 'modified'],
      ['scratch.txt', 'untracked'],
    ]);
    assert.equal(result.changesTotal, 2);
    assert.equal(result.unpushed.kind, 'remotes', 'no upstream: compared with every remote branch');
    assert.equal(result.unpushed.total, 2);
    assert.deepEqual(
      result.unpushed.commits.map((c) => c.subject),
      ['add two.txt', 'add one.txt'],
    );
    assert.equal(result.unpushed.commits[0].files, 1);
    assert.equal(result.unpushed.commits[0].insertions, 2);
    assert.ok(result.unpushed.commits[0].time > 0);
    assert.match(result.unpushed.commits[0].shortHash, /^[0-9a-f]{7,}$/);

    // Pushed with an upstream: one more commit is the only one not pushed.
    gitIn(tree, 'push', '-q', '-u', 'origin', 'feat/x');
    commitIn(tree, 'three.txt', '3\n');
    const ahead = await worktrees.worktreeChanges(t.projectId, tree);
    assert.equal(ahead.unpushed.kind, 'upstream');
    assert.equal(ahead.unpushed.base, 'origin/feat/x');
    assert.deepEqual(
      ahead.unpushed.commits.map((c) => c.subject),
      ['add three.txt'],
    );
    assert.equal(ahead.ahead, 1);

    const diff = await worktrees.worktreeFileDiff(t.projectId, tree, 'README.md');
    assert.equal(diff.ok, true);
    assert.match(diff.diff, /^\+more$/m);
    const untracked = await worktrees.worktreeFileDiff(t.projectId, tree, 'scratch.txt');
    assert.match(untracked.diff, /^\+wip$/m);
    await assert.rejects(worktrees.worktreeFileDiff(t.projectId, tree, '../outside.txt'), /outside the repository/);
    await assert.rejects(worktrees.worktreeFileDiff(t.projectId, tree, 'one.txt'), /not currently changed/);
  } finally {
    t.cleanup();
  }
});

test("worktreeChanges without a remote compares with the main worktree's branch, and refuses foreign folders", { skip }, async () => {
  const t = await setup();
  const stranger = makeRepo(path.join(t.base, 'stranger'));
  try {
    const created = await worktrees.createWorktree(t.projectId, { repoPath: t.app, mode: 'new', branch: 'solo' });
    assert.equal(created.ok, true, created.error);
    commitIn(created.worktree.path, 'solo.txt', 'solo\n');
    const result = await worktrees.worktreeChanges(t.projectId, created.worktree.path);
    assert.equal(result.unpushed.kind, 'local');
    assert.equal(result.unpushed.base, 'main');
    assert.deepEqual(
      result.unpushed.commits.map((c) => c.subject),
      ['add solo.txt'],
    );
    const main = await worktrees.worktreeChanges(t.projectId, t.app);
    assert.equal(main.unpushed.kind, 'none', 'the main worktree with no remote has nothing to compare with');
    await assert.rejects(worktrees.worktreeChanges(t.projectId, stranger), /not a worktree of this project/);
    await assert.rejects(worktrees.worktreeFileDiff(t.projectId, stranger, 'README.md'), /not a worktree of this project/);
  } finally {
    t.cleanup();
  }
});

test('a new worktree can start an OpenCode session', () => {
  assert.equal(worktrees.normalizeSettings({ startAfterCreate: 'opencode' }).startAfterCreate, 'opencode');
});
