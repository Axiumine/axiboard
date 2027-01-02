// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// worktrees.js: finding a project's repositories, the path boundary, and the
// Worktrees tab's actions, against real throwaway repositories.
const srcPaths = require('../testing/paths');
const { skip, gitIn, makeRepo, commitIn, setup, byName } = require('./helpers/worktrees-rig');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const worktrees = require(srcPaths.file('worktrees'));

test('findNestedRepos finds clones and worktrees but skips dependencies, hidden folders and deep ones', () => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-scan-')));
  try {
    const mark = (rel, asFile = false) => {
      const dir = path.join(base, rel);
      fs.mkdirSync(dir, { recursive: true });
      if (asFile) fs.writeFileSync(path.join(dir, '.git'), 'gitdir: elsewhere\n');
      else fs.mkdirSync(path.join(dir, '.git'));
    };
    mark('one');
    mark('group/two');
    mark('group/two/inner'); // inside a repository: not searched
    mark('.claude/worktrees/three', true);
    mark('node_modules/pkg');
    mark('.cache/four');
    mark('a/b/c/too-deep');
    const found = worktrees
      .findNestedRepos(base)
      .map((dir) => path.relative(base, dir))
      .sort();
    assert.deepEqual(found, [path.join('.claude', 'worktrees', 'three'), path.join('group', 'two'), 'one']);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('the tab lists every repository of a workspace folder with its worktrees and their kind', { skip }, async () => {
  const t = await setup();
  try {
    const created = await worktrees.createWorktree(t.projectId, { repoPath: t.app, mode: 'new', branch: 'feat/login' });
    assert.equal(created.ok, true, created.error);
    assert.equal(created.worktree.path, path.join(t.workspace, 'app.worktrees', 'feat-login'), 'next to the repository');
    const claude = path.join(t.app, '.claude', 'worktrees', 'quick-fix');
    gitIn(t.app, 'worktree', 'add', '-q', '-b', 'quick-fix', claude);
    const codex = path.join(t.base, 'codex-home', 'worktrees', 'abc', 'app');
    gitIn(t.app, 'worktree', 'add', '-q', '--detach', codex);
    const other = path.join(t.base, 'somewhere');
    gitIn(t.app, 'worktree', 'add', '-q', '-b', 'other', other);
    fs.writeFileSync(path.join(other, 'scratch.txt'), 'wip\n');
    // Written "tomorrow": the last modification is the file's, not the commit's.
    const later = new Date(Date.now() + 24 * 3600 * 1000);
    fs.utimesSync(path.join(other, 'scratch.txt'), later, later);

    const result = await worktrees.listProjectWorktrees(t.projectId);
    assert.equal(result.ok, true);
    const repos = byName(result);
    assert.deepEqual([...repos.keys()], ['app', 'lib']);
    const app = repos.get('app');
    assert.equal(app.mainPath, t.app);
    assert.equal(app.nested, true, 'found inside the attached folder');
    assert.deepEqual(app.attachedFolders, [t.workspace]);
    const kinds = Object.fromEntries(app.worktrees.map((item) => [item.path, item.kind]));
    assert.deepEqual(kinds, {
      [t.app]: 'main',
      [created.worktree.path]: 'classic',
      [claude]: 'claude',
      [codex]: 'codex',
      [other]: 'other',
    });
    const otherRow = app.worktrees.find((item) => item.path === other);
    assert.equal(otherRow.dirty, true);
    assert.equal(otherRow.branch, 'other');
    assert.equal(otherRow.lastCommit.subject, 'init');
    assert.ok(otherRow.created > 0);
    assert.equal(Math.round(otherRow.modified / 1000), Math.round(later.getTime() / 1000), 'the changed file is the latest change');
    // A clean worktree: its last commit, or its creation when that is later.
    const loginRow = app.worktrees.find((item) => item.path === created.worktree.path);
    assert.equal(loginRow.modified, Math.max(loginRow.lastCommit.time, loginRow.created));
    assert.equal(app.worktrees.find((item) => item.path === codex).detached, true);
    assert.equal(repos.get('lib').worktrees.length, 1);
    assert.equal(result.settings.pathTemplate, worktrees.DEFAULT_PATH_TEMPLATE);
  } finally {
    t.cleanup();
  }
});

test('actions refuse paths outside the project and the main worktree', { skip }, async () => {
  const t = await setup();
  const stranger = makeRepo(path.join(t.base, 'stranger'));
  try {
    const foreign = path.join(t.base, 'stranger.worktrees', 'x');
    gitIn(stranger, 'worktree', 'add', '-q', '-b', 'x', foreign);
    await assert.rejects(worktrees.lockWorktree(t.projectId, foreign, 'no'), /not a worktree of this project/);
    await assert.rejects(worktrees.removeWorktree(t.projectId, foreign, { force: true }), /not a worktree of this project/);
    await assert.rejects(worktrees.createWorktree(t.projectId, { repoPath: stranger, mode: 'new', branch: 'y' }), /not a worktree of this project/);
    await assert.rejects(worktrees.lockWorktree(t.projectId, t.app, 'no'), /main worktree/);
    await assert.rejects(worktrees.removeWorktree(t.projectId, t.app), /main worktree/);
    await assert.rejects(worktrees.listProjectWorktrees('missing'), /Project not found/);
    assert.ok(fs.existsSync(foreign), 'untouched');
  } finally {
    t.cleanup();
  }
});

test('create checks out new, existing, remote and detached heads, numbers busy folders, and copies local files', { skip }, async () => {
  const t = await setup();
  try {
    fs.writeFileSync(path.join(t.app, '.env'), 'SECRET=1\n');
    fs.writeFileSync(path.join(t.app, '.env.example'), 'SECRET=\n');
    fs.mkdirSync(path.join(t.app, 'config'));
    fs.writeFileSync(path.join(t.app, 'config', 'local.json'), '{}\n');
    fs.mkdirSync(path.join(t.app, 'node_modules', 'dep'), { recursive: true });
    fs.writeFileSync(path.join(t.app, 'node_modules', 'dep', '.env'), 'no\n');
    worktrees.setSettings(t.projectId, { copyPatterns: ['.env*', 'config/*.json', '**/.env'], copyIgnores: ['.env.example'] });

    const first = await worktrees.createWorktree(t.projectId, { repoPath: t.app, mode: 'new', branch: 'topic' });
    assert.equal(first.ok, true, first.error);
    assert.deepEqual(first.copied, ['.env', 'config/local.json']);
    assert.equal(fs.readFileSync(path.join(first.worktree.path, '.env'), 'utf8'), 'SECRET=1\n');
    assert.ok(!fs.existsSync(path.join(first.worktree.path, 'node_modules')), 'dependencies are not searched');

    // The same ref name again gets a numbered folder.
    const suggested = await worktrees.suggestWorktreePath(t.projectId, t.app, 'topic');
    assert.equal(suggested.path, path.join(t.workspace, 'app.worktrees', 'topic-2'));

    assert.match((await worktrees.createWorktree(t.projectId, { repoPath: t.app, mode: 'new', branch: 'topic' })).error, /already exists/);
    assert.match((await worktrees.createWorktree(t.projectId, { repoPath: t.app, mode: 'new', branch: 'bad name' })).error, /Not a valid branch name/);
    assert.match((await worktrees.createWorktree(t.projectId, { repoPath: t.app, mode: 'existing', branch: 'main' })).error, /already checked out/);

    gitIn(t.app, 'branch', 'later');
    const existing = await worktrees.createWorktree(t.projectId, {
      repoPath: t.app,
      mode: 'existing',
      branch: 'later',
      path: path.join(t.base, 'custom', 'later'),
      attach: true,
    });
    assert.equal(existing.ok, true, existing.error);
    assert.equal(existing.attached, true);
    const folder = t.db.listProjectFolders(t.projectId).find((f) => f.path === existing.worktree.path);
    assert.deepEqual({ mode: folder.mode, sourcePath: folder.sourcePath, branch: folder.branch }, { mode: 'worktree', sourcePath: t.app, branch: 'later' });

    const head = gitIn(t.app, 'rev-parse', 'HEAD');
    const detached = await worktrees.createWorktree(t.projectId, { repoPath: t.app, mode: 'detached', startPoint: 'main' });
    assert.equal(detached.ok, true, detached.error);
    assert.equal(gitIn(detached.worktree.path, 'rev-parse', 'HEAD'), head);
    assert.equal(path.basename(detached.worktree.path), 'main');

    // A remote branch becomes a local branch that tracks it.
    const clone = path.join(t.workspace, 'lib-clone');
    gitIn(t.lib, 'branch', 'shared');
    gitIn(t.workspace, 'clone', '-q', t.lib, clone);
    const branches = await worktrees.listRepoBranches(t.projectId, clone);
    assert.ok(branches.remote.some((item) => item.name === 'origin/shared'));
    assert.equal(branches.checkedOut.main, clone);
    const remote = await worktrees.createWorktree(t.projectId, { repoPath: clone, mode: 'remote', remoteBranch: 'origin/shared' });
    assert.equal(remote.ok, true, remote.error);
    assert.equal(remote.worktree.branch, 'shared');
    assert.equal(gitIn(remote.worktree.path, 'rev-parse', '--abbrev-ref', '@{upstream}'), 'origin/shared');
  } finally {
    t.cleanup();
  }
});

test('remove asks first for local changes, runs the pre-remove command, and can delete the branch', { skip }, async () => {
  const t = await setup();
  const marker = path.join(t.base, 'pre-remove.log');
  try {
    const made = await worktrees.createWorktree(t.projectId, { repoPath: t.app, mode: 'new', branch: 'wip', attach: true });
    const wt = made.worktree.path;
    commitIn(wt, 'work.txt', 'work\n');
    fs.writeFileSync(path.join(wt, 'unsaved.txt'), 'unsaved\n');
    worktrees.setSettings(t.projectId, { preRemoveCmd: `echo "$AXIBOARD_BRANCH" >> "${marker}"` });

    const refused = await worktrees.removeWorktree(t.projectId, wt);
    assert.equal(refused.dirty, true);
    assert.ok(!fs.existsSync(marker), 'nothing ran before asking');

    worktrees.setSettings(t.projectId, { preRemoveCmd: 'echo teardown failed >&2; exit 3' });
    const failed = await worktrees.removeWorktree(t.projectId, wt, { force: true });
    assert.equal(failed.hookFailed, true);
    assert.match(failed.error, /exited with code 3/);
    assert.match(failed.output, /teardown failed/);
    assert.ok(fs.existsSync(wt), 'kept when the command fails');

    worktrees.setSettings(t.projectId, { preRemoveCmd: `echo "$AXIBOARD_BRANCH" >> "${marker}"` });
    const removed = await worktrees.removeWorktree(t.projectId, wt, { force: true, deleteBranch: true });
    assert.equal(removed.ok, true, removed.error);
    assert.equal(fs.readFileSync(marker, 'utf8').trim(), 'wip');
    assert.ok(!fs.existsSync(wt));
    assert.equal(
      t.db.listProjectFolders(t.projectId).some((f) => f.path === wt),
      false,
      'detached from the project',
    );
    assert.equal(removed.branchDeleted, false);
    assert.equal(removed.unmerged, true, 'the branch has a commit main does not');

    const forced = await worktrees.deleteBranch(t.projectId, t.app, 'wip', { force: true });
    assert.equal(forced.ok, true, forced.error);
    assert.equal(gitIn(t.app, 'branch', '--list', 'wip'), '');
  } finally {
    t.cleanup();
  }
});

test('lock, unlock, move and repair', { skip }, async () => {
  const t = await setup();
  try {
    const made = await worktrees.createWorktree(t.projectId, { repoPath: t.app, mode: 'new', branch: 'mover', attach: true });
    const wt = made.worktree.path;
    const track = { id: 'track-1', projectId: t.projectId, name: 'Track', cwd: path.join(wt, 'src') };
    t.db.insertTrack(track);
    t.db.updateProject(t.projectId, { defaultCwd: wt });

    assert.equal((await worktrees.lockWorktree(t.projectId, wt, 'demo')).ok, true);
    const listed = byName(await worktrees.listProjectWorktrees(t.projectId))
      .get('app')
      .worktrees.find((item) => item.path === wt);
    assert.equal(listed.lockReason, 'demo');
    assert.equal((await worktrees.removeWorktree(t.projectId, wt)).locked, true);
    assert.equal((await worktrees.moveWorktree(t.projectId, wt, path.join(t.base, 'moved'))).locked, true);
    assert.equal((await worktrees.unlockWorktree(t.projectId, wt)).ok, true);

    const target = path.join(t.base, 'moved', 'mover');
    const moved = await worktrees.moveWorktree(t.projectId, wt, target);
    assert.equal(moved.ok, true, moved.error);
    assert.ok(fs.existsSync(path.join(target, 'README.md')));
    const folders = t.db.listProjectFolders(t.projectId);
    assert.ok(
      folders.some((f) => f.path === target && f.mode === 'worktree' && f.branch === 'mover'),
      'row follows',
    );
    assert.ok(!folders.some((f) => f.path === wt));
    assert.equal(t.db.getProject(t.projectId).defaultCwd, target);
    assert.equal(t.db.getTrack('track-1').cwd, path.join(target, 'src'));

    // Moved by hand: git loses it until repaired from the new place.
    const byHand = path.join(t.base, 'by-hand');
    fs.renameSync(target, byHand);
    assert.match((await worktrees.repairWorktrees(t.projectId, t.app, [path.join(t.base, 'nowhere')])).error, /not a worktree/);
    const repaired = await worktrees.repairWorktrees(t.projectId, t.app, [byHand]);
    assert.equal(repaired.ok, true);
    const after = byName(await worktrees.listProjectWorktrees(t.projectId)).get('app').worktrees;
    assert.ok(after.some((item) => item.path === byHand && item.branch === 'mover' && !item.prunable));
  } finally {
    t.cleanup();
  }
});

test('prune previews missing worktrees and detaches the project rows left behind', { skip }, async () => {
  const t = await setup();
  try {
    const made = await worktrees.createWorktree(t.projectId, { repoPath: t.app, mode: 'new', branch: 'gone', attach: true });
    fs.rmSync(made.worktree.path, { recursive: true, force: true });
    const preview = await worktrees.prunePreview(t.projectId, t.app);
    assert.deepEqual(
      preview.worktrees.map((item) => item.branch),
      ['gone'],
    );
    assert.deepEqual(
      preview.staleFolders.map((item) => item.path),
      [made.worktree.path],
    );
    const pruned = await worktrees.pruneWorktrees(t.projectId, t.app, { detachStale: true });
    assert.deepEqual({ pruned: pruned.pruned, detached: pruned.detached }, { pruned: 1, detached: 1 });
    assert.equal((await worktrees.prunePreview(t.projectId, t.app)).worktrees.length, 0);
    assert.equal(t.db.listProjectFolders(t.projectId).length, 1, 'only the workspace folder is left');
  } finally {
    t.cleanup();
  }
});

test('merged worktrees: only clean, unlocked ones whose branch is in the base can go', { skip }, async () => {
  const t = await setup();
  try {
    const done = (await worktrees.createWorktree(t.projectId, { repoPath: t.app, mode: 'new', branch: 'done' })).worktree.path;
    const dirty = (await worktrees.createWorktree(t.projectId, { repoPath: t.app, mode: 'new', branch: 'dirty' })).worktree.path;
    const ahead = (await worktrees.createWorktree(t.projectId, { repoPath: t.app, mode: 'new', branch: 'ahead' })).worktree.path;
    fs.writeFileSync(path.join(dirty, 'x.txt'), 'x\n');
    commitIn(ahead, 'new.txt', 'new\n');
    const result = await worktrees.mergedWorktrees(t.projectId, t.app);
    assert.equal(result.base, 'main');
    const rows = Object.fromEntries(result.worktrees.map((item) => [item.branch, item]));
    assert.deepEqual(Object.keys(rows).sort(), ['dirty', 'done']);
    assert.equal(rows.done.eligible, true);
    assert.equal(rows.done.path, done);
    assert.equal(rows.done.fresh, true, 'no commits of its own: not ticked for the user');
    assert.equal(rows.dirty.eligible, false);
    assert.equal(rows.dirty.reason, 'Uncommitted changes');
  } finally {
    t.cleanup();
  }
});

test('a worktree whose post-checkout hook fails is made and attached, with the hook as a warning', { skip: skip || process.platform === 'win32' }, async () => {
  const t = await setup();
  try {
    fs.writeFileSync(path.join(t.app, '.git', 'hooks', 'post-checkout'), '#!/bin/sh\necho HOOK-SAYS-NO >&2\nexit 1\n', { mode: 0o755 });
    const made = await worktrees.createWorktree(t.projectId, { repoPath: t.app, mode: 'new', branch: 'hooked', attach: true });
    assert.equal(made.ok, true, made.error);
    assert.equal(made.attached, true);
    assert.match(made.warnings[0], /^The worktree is there, but a hook of it failed: [\s\S]*HOOK-SAYS-NO/);
    assert.equal(fs.existsSync(path.join(made.worktree.path, '.git')), true);
  } finally {
    t.cleanup();
  }
});
