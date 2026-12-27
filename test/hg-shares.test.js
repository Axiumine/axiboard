// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-shares.ts, what it lists and makes: the twins of worktrees.ts over Mercurial shares.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const fx = require('../testing/hg-fixtures');
const srcPaths = require('../testing/paths');
const { setup, repoAt } = require('../testing/hg-share-fixtures');

const shares = require(srcPaths.file('hg-shares'));
const { requireProjectRepository } = require(srcPaths.file('hg-share-list'));

const skip = { skip: fx.skip };
const exists = (file) => fs.existsSync(file);
const shareByHand = (source, target, ...args) => fx.hg(source, ['--config=extensions.share=', 'share', ...args, source, target]);
const bookmarksIn = (repo) => fx.hg(repo, ['bookmarks', '--template={bookmark}\\n']).split('\n').filter(Boolean);

test('a new share gets its own bookmark, shared with the repository, and is listed beside it', skip, async (t) => {
  const p = await setup(t);
  const made = await p.shares.createWorktree(p.projectId, { repoPath: p.app, mode: 'new', branch: 'feat/login' });
  const target = path.join(p.workspace, 'app.worktrees', 'feat-login');
  assert.deepEqual(made, {
    ok: true,
    worktree: { path: target, branch: 'feat/login', mainPath: p.app },
    copied: [],
    attached: false,
    warnings: [],
    postCreateCmd: '',
    postCreateForAgents: false,
  });
  assert.deepEqual(bookmarksIn(p.app), ['feat/login'], "the bookmark is the repository's");
  fx.commit(target, 'in the share', { 'new.txt': 'n\n' });
  assert.equal(fx.hg(p.app, ['log', '-r', 'bookmark("feat/login")', '-T', '{desc}']), 'in the share', 'as hg reads it by hand');

  const repo = await p.listed();
  assert.equal(repo.id, path.join(p.app, '.hg'));
  assert.equal(repo.mainPath, p.app);
  assert.equal(repo.nested, true);
  assert.deepEqual(repo.attachedFolders, [p.workspace]);
  const main = repo.at.get(p.app);
  assert.equal(main.isMain, true);
  assert.equal(main.kind, 'main');
  assert.equal(main.branch, 'default', 'no bookmark active: the named branch');
  const share = repo.at.get(target);
  assert.deepEqual([share.branch, share.detached, share.dirty, share.kind, share.hg, share.exists, share.attached, share.lastCommit.subject], ['feat/login', false, false, 'classic', true, true, false, 'in the share']);
  assert.ok(share.created && share.modified >= share.created);

  fx.write(target, { 'new.txt': 'changed\n', 'gone-soon': 'x' });
  fs.rmSync(path.join(target, 'README.md'));
  assert.equal((await p.listed()).at.get(target).dirty, true);
});

test('a share starts from a bookmark or a revision; a detached one has no bookmark', skip, async (t) => {
  const p = await setup(t);
  fx.hg(p.app, ['bookmark', '-i', 'old']);
  fx.commit(p.app, 'second', { 'two.txt': '2\n' });
  const fromBookmark = await p.share('a', { startPoint: 'old' });
  assert.equal(exists(path.join(fromBookmark, 'two.txt')), false);
  const fromRevision = await p.share('b', { startPoint: '0' });
  assert.equal(exists(path.join(fromRevision, 'two.txt')), false);
  const fromHead = await p.share('c', { startPoint: 'HEAD' });
  assert.equal(exists(path.join(fromHead, 'two.txt')), true);

  const detached = await p.shares.createWorktree(p.projectId, { repoPath: p.app, mode: 'detached' });
  assert.deepEqual([detached.worktree.branch, path.basename(detached.worktree.path)], ['', 'detached']);
  const at = await p.shares.createWorktree(p.projectId, { repoPath: p.app, mode: 'detached', startPoint: '0' });
  assert.equal(path.basename(at.worktree.path), '0');
  const listed = (await p.listed()).at.get(at.worktree.path);
  assert.deepEqual([listed.detached, listed.branch, listed.head.length], [true, '', 40]);
});

test('an existing bookmark is checked out where no other working copy has it', skip, async (t) => {
  const p = await setup(t);
  fx.hg(p.app, ['bookmark', '-i', 'parked']);
  const target = path.join(p.base, 'parked');
  fs.mkdirSync(target);
  const made = await p.shares.createWorktree(p.projectId, { repoPath: p.app, mode: 'existing', branch: ' parked ', path: target });
  assert.deepEqual([made.error, made.worktree.path, made.worktree.branch], [undefined, target, 'parked']);
  assert.equal((await p.listed()).at.get(target).branch, 'parked');

  const again = await p.shares.createWorktree(p.projectId, { repoPath: p.app, mode: 'existing', branch: 'parked' });
  assert.equal(again.error, `parked is already checked out in ${target}`);
  const none = await p.shares.createWorktree(p.projectId, { repoPath: p.app, mode: 'existing', branch: 'nope' });
  assert.equal(none.error, 'No bookmark named nope');
  const empty = await p.shares.createWorktree(p.projectId, { repoPath: p.app, mode: 'existing' });
  assert.equal(empty.error, 'No bookmark named (empty)');
});

test('what cannot be made says why and leaves nothing', skip, async (t) => {
  const p = await setup(t);
  fx.hg(p.app, ['bookmark', '-i', 'taken']);
  const create = (spec) => p.shares.createWorktree(p.projectId, { repoPath: p.app, ...spec }).then((result) => result.error);
  for (const branch of ['', '-x', 'a:b', 'tip', '12']) {
    assert.equal(await create({ mode: 'new', branch }), `Not a valid bookmark name: ${branch || '(empty)'}`);
  }
  assert.match(await create({ mode: 'new', branch: 'taken' }), /already exists: pick it under Existing bookmark/);
  assert.equal(await create({ mode: 'new', branch: 'x', startPoint: 'nowhere' }), 'No revision named nowhere');
  assert.equal(await create({ mode: 'detached', startPoint: 'nowhere' }), 'No revision named nowhere');
  assert.match(await create({ mode: 'remote', remoteBranch: 'origin/x' }), /no remote branches/);
  assert.equal(await create({}), 'Pick what the worktree checks out');
  assert.match(await create({ mode: 'new', branch: 'x', path: p.app }), /already exists$/);
  assert.match(await create({ mode: 'new', branch: 'x', path: path.join(p.app, 'README.md') }), /already exists$/);
  assert.match(await create({ mode: 'new', branch: 'x', path: path.join(p.app, 'README.md', 'sub') }), /ENOTDIR|EEXIST/);

  // hg refuses a bookmark named as a branch: only then, and the share made for it goes again.
  const target = path.join(p.base, 'half');
  assert.match(await create({ mode: 'new', branch: 'default', path: target }), /existing branch/);
  assert.equal(exists(target), false);
  assert.deepEqual(bookmarksIn(p.app), ['taken']);

  const bare = path.join(p.workspace, 'bare');
  fs.mkdirSync(bare);
  fx.hg(bare, ['init']);
  assert.equal((await p.shares.createWorktree(p.projectId, { repoPath: bare, mode: 'new', branch: 'x' })).error, 'This repository has no commit yet');
});

test('hg share failing is the answer', { skip: fx.skipPosix }, async (t) => {
  const p = await setup(t);
  fx.fakeHg(t, 'case " $* " in *" share "*--noupdate*) echo "abort: no share for you" >&2; exit 255;; esac\nexec "$REAL_HG" "$@"');
  const result = await p.shares.createWorktree(p.projectId, { repoPath: p.app, mode: 'new', branch: 'x' });
  assert.deepEqual(result, { error: 'no share for you' });
});

test('the Worktrees settings bring files into the share, run the command and attach it', skip, async (t) => {
  const p = await setup(t);
  fx.write(p.app, { '.env': 'A=1\n', 'config/local.json': '{}' });
  p.settings({ copyPatterns: ['config/*.json', '**/*'], copyIgnores: ['README.md'], postCreateCmd: 'echo "$AXIBOARD_BRANCH at $AXIBOARD_MAIN_WORKTREE" > hook.txt', postCreateForAgents: true });
  const made = await p.shares.createWorktree(p.projectId, { repoPath: p.app, mode: 'new', branch: 'env', copyEnv: ['.env'], attach: true });
  assert.deepEqual([made.attached, made.postCreateForAgents], [true, true]);
  assert.deepEqual(made.copied, ['.env', 'config']);
  const target = made.worktree.path;
  assert.equal(fs.readFileSync(path.join(target, '.hg', 'sharedpath'), 'utf8'), path.join(p.app, '.hg'), 'no .hg file was copied over');
  assert.deepEqual(p.folders(), [p.workspace, target]);
  const listed = (await p.listed()).at.get(target);
  assert.deepEqual([listed.attached, listed.kind, listed.attachedMode, listed.attachedPath], [true, 'axiboard', 'worktree', null]);

  const ran = await p.shares.runPostCreate(p.projectId, target);
  assert.equal(ran.ok, true);
  assert.equal(fs.readFileSync(path.join(target, 'hook.txt'), 'utf8'), `env at ${p.app}\n`);
  p.settings({ postCreateCmd: 'echo nope; exit 3' });
  assert.deepEqual(await p.shares.runPostCreate(p.projectId, target), { error: 'The post-create command exited with code 3', output: 'nope' });
  p.settings({ postCreateCmd: '' });
  assert.deepEqual(await p.shares.runPostCreate(p.projectId, target), { ok: true, skipped: true });
});

test('a share that cannot be attached is made and says so', skip, async (t) => {
  const p = await setup(t);
  p.init({ projects: { ...p.projects, registerWorktreeFolder: async () => ({ error: 'no room' }) } });
  const made = await p.shares.createWorktree(p.projectId, { repoPath: p.app, mode: 'new', branch: 'x', attach: true });
  assert.deepEqual([made.ok, made.attached, made.warnings], [true, false, ['Not attached to the project: no room']]);
});

test('the branches are the bookmarks, with the working copy each is checked out in', skip, async (t) => {
  const p = await setup(t);
  fx.hg(p.app, ['bookmark', '-i', 'free']);
  const share = await p.share('held');
  const branches = await p.shares.listRepoBranches(p.projectId, share);
  assert.deepEqual([branches.ok, branches.hg, branches.remote, branches.defaultBranch, branches.mainBranch], [true, true, [], '', 'default']);
  assert.deepEqual(
    branches.local.map((item) => item.name),
    ['free', 'held'],
  );
  assert.deepEqual(branches.checkedOut, { held: share });
  fx.hg(p.app, ['bookmark', '@']);
  const again = await p.shares.listRepoBranches(p.projectId, p.app);
  assert.deepEqual([again.defaultBranch, again.mainBranch], ['@', '@']);
  assert.deepEqual(await p.shares.suggestWorktreePath(p.projectId, p.app, 'a/b'), { ok: true, path: path.join(p.workspace, 'app.worktrees', 'a-b') });
});

test("shares made by hand are found beside the repository, in the usual folders and in the project's", skip, async (t) => {
  const p = await setup(t);
  const beside = path.join(p.workspace, 'app-feature');
  const claude = path.join(p.app, '.claude', 'worktrees', 'quick');
  const relative = path.join(p.workspace, 'group', 'deep');
  const other = repoAt(path.join(p.base, 'elsewhere'));
  const stranger = path.join(p.workspace, 'stranger');
  fs.mkdirSync(path.dirname(claude), { recursive: true });
  fs.mkdirSync(path.dirname(relative), { recursive: true });
  shareByHand(p.app, beside);
  shareByHand(p.app, claude);
  shareByHand(p.app, relative, '--relative');
  shareByHand(other, stranger);

  const repo = await p.listed();
  assert.deepEqual([...repo.at.keys()].sort(), [p.app, claude, beside, relative].sort());
  assert.equal(repo.at.get(claude).kind, 'claude');
  assert.equal(repo.at.get(relative).detached, true);
  assert.equal((await p.listed('elsewhere')).at.has(stranger), true, 'a share found in the project brings its repository');
});

test('a project folder that is a repository goes by "project", first, and cannot be changed', skip, async (t) => {
  const p = await setup(t);
  const root = p.db.rows.projects[0].root;
  fx.hg(root, ['init']);
  fx.commit(root, 'root', { 'a.txt': 'a\n' });
  const result = await p.shares.listProjectWorktrees(p.projectId);
  assert.deepEqual(
    result.repositories.map((repo) => [repo.name, !!repo.project]),
    [
      ['project', true],
      ['app', false],
    ],
  );
  assert.equal(result.repositories[0].worktrees[0].projectFolder, true);
  assert.deepEqual(await p.shares.attachToProject(p.projectId, root), { error: 'The project folder is part of the project already' });
});

test('a project folder that is a share of another repository is not moved or removed', skip, async (t) => {
  const p = await setup(t);
  const root = p.db.rows.projects[0].root;
  const source = repoAt(path.join(p.base, 'source'));
  const spare = path.join(p.base, 'spare');
  shareByHand(source, spare);
  fs.renameSync(path.join(spare, '.hg'), path.join(root, '.hg'));
  await assert.rejects(p.shares.removeWorktree(p.projectId, root), /The project folder cannot be changed here/);
});

test('a repository hg cannot read says so in its place', skip, async (t) => {
  const p = await setup(t);
  const broken = repoAt(path.join(p.workspace, 'broken'));
  fs.appendFileSync(path.join(broken, '.hg', 'requires'), 'from-the-future\n');
  const repo = await p.listed('broken');
  assert.deepEqual(repo.worktrees, []);
  assert.match(repo.error, /from-the-future|requirement/);
});

test('a folder of the project that is gone is left out; the path asked for must be a checkout', skip, async (t) => {
  const p = await setup(t);
  p.db.upsertProjectFolder({ projectId: p.projectId, path: path.join(p.base, 'gone') });
  assert.equal((await p.shares.listProjectWorktrees(p.projectId)).repositories.length, 1);
  await assert.rejects(requireProjectRepository(p.projectId, p.base), /not a worktree of this project/);
  await assert.rejects(requireProjectRepository(p.projectId, ''), /A worktree path is required/);
  await assert.rejects(p.shares.listProjectWorktrees('nope'), /Project not found/);
});

test('attach and detach a share and the main working copy', skip, async (t) => {
  const p = await setup(t);
  const share = await p.share('a');
  assert.equal((await p.shares.attachToProject(p.projectId, share)).ok, true);
  assert.equal(p.db.listProjectFolders(p.projectId)[1].branch, 'a');
  assert.deepEqual(await p.shares.attachToProject(p.projectId, share), { ok: true, alreadyAttached: true });
  assert.equal((await p.shares.detachFromProject(p.projectId, share)).ok, true);
  assert.deepEqual(await p.shares.detachFromProject(p.projectId, share), { ok: true });
  assert.equal(exists(share), true, 'detaching keeps the folder');
  await p.shares.attachToProject(p.projectId, p.app);
  assert.deepEqual(
    p.db.listProjectFolders(p.projectId).map((folder) => [folder.path, folder.mode]),
    [
      [p.workspace, 'in-place'],
      [p.app, 'in-place'],
    ],
  );
});

test('an attached folder that is a link, or records nothing about its source, is read as it is', { skip: fx.skipPosix }, async (t) => {
  const p = await setup(t);
  const share = await p.share('linked');
  const link = path.join(p.base, 'link');
  fs.symlinkSync(share, link);
  p.db.upsertProjectFolder({ projectId: p.projectId, path: link });
  p.db.upsertProjectFolder({ projectId: p.projectId, path: path.join(p.base, 'no-source'), mode: 'worktree' });
  assert.equal((await p.listed()).at.get(share).attachedPath, link);
});

test('repositories of one name are told apart by their paths; an empty one has no commit', skip, async (t) => {
  const p = await setup(t);
  const second = repoAt(path.join(p.workspace, 'other', 'app'));
  const bare = path.join(p.workspace, 'bare');
  fs.mkdirSync(bare);
  fx.hg(bare, ['init']);
  const { repositories } = await p.shares.listProjectWorktrees(p.projectId);
  assert.deepEqual(
    repositories.map((repo) => repo.mainPath),
    [p.app, second, bare],
  );
  assert.deepEqual([repositories[2].worktrees[0].lastCommit, repositories[2].worktrees[0].head], [null, '']);
});

test('a share with bookmarks of its own, and a spoiled list of shares, are read as far as they go', skip, async (t) => {
  const p = await setup(t);
  const own = path.join(p.workspace, 'own');
  fx.hg(p.app, ['--config=extensions.share=', 'share', '-q', p.app, own]);
  fx.hg(own, ['bookmark', 'only-there']);
  const merged = await p.shares.mergedWorktrees(p.projectId, p.app);
  assert.deepEqual(merged.worktrees, []);

  const records = path.join(p.app, '.hg', 'axiboard-shares');
  const away = path.join(p.base, 'away');
  fx.hg(p.app, ['--config=extensions.share=', 'share', '-q', p.app, away]);
  fs.writeFileSync(records, JSON.stringify([{ path: 'relative' }, null, { path: away, start: 7 }]));
  assert.equal((await p.listed()).at.has(away), true);
  for (const spoiled of ['{}', 'not json']) {
    fs.writeFileSync(records, spoiled);
    assert.equal((await p.listed()).at.has(away), false);
  }

  const orphan = path.join(p.workspace, 'orphan');
  fs.mkdirSync(path.join(orphan, '.hg'), { recursive: true });
  fs.writeFileSync(path.join(orphan, '.hg', 'sharedpath'), path.join(p.base, 'no-such-repo', '.hg'));
  assert.equal((await p.listed()).at.has(orphan), false);
});

test('what Mercurial cannot do with a share is answered so', async () => {
  for (const name of ['lockWorktree', 'unlockWorktree', 'repairWorktrees', 'prunePreview', 'pruneWorktrees']) {
    assert.match((await shares[name]('p', '/w')).error, /^Mercurial /, name);
  }
});
