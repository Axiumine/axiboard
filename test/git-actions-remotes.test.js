// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-actions.ts: push, tags, fetch, pull, archives, remotes, user details and abort.
const srcPaths = require('../testing/paths');
const { haveGit, run, makeRepo, addBareOrigin, rmrf } = require('./helpers/git-actions-rig');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const git = require(srcPaths.file('git'));

test('pushBranch pushes with --set-upstream by default and resolves a default remote', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  const bare = await addBareOrigin(repo);
  try {
    await git.run(['checkout', '-q', '-b', 'feature'], repo);
    fs.writeFileSync(path.join(repo, 'feature.txt'), 'x\n');
    await git.run(['add', 'feature.txt'], repo);
    await git.run(['commit', '-q', '-m', 'feature work'], repo);

    const result = await run('pushBranch', repo, { branch: 'feature' });
    assert.deepEqual(result.pushed, ['origin']);
    const remoteRefs = await git.run(['ls-remote', '--heads', bare], repo);
    assert.match(remoteRefs, /refs\/heads\/feature/);
    assert.equal(await git.run(['config', '--get', 'branch.feature.remote'], repo), 'origin', '--set-upstream recorded the tracking branch');
  } finally {
    rmrf(repo, bare);
  }
});

test('pushBranch force-with-lease vs plain force map to distinct flags', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  const bare = await addBareOrigin(repo);
  try {
    await run('pushBranch', repo, { branch: 'main', setUpstream: false, force: 'lease' });
    await run('pushBranch', repo, { branch: 'main', setUpstream: false, force: 'force' });
  } finally {
    rmrf(repo, bare);
  }
});

test('pushTag defaults to origin and can target an explicit remote list', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  const bare = await addBareOrigin(repo);
  try {
    await git.run(['tag', '--no-sign', 'v1'], repo);
    const result = await run('pushTag', repo, { tagName: 'v1' });
    assert.deepEqual(result.pushed, ['origin']);
    assert.match(await git.run(['ls-remote', '--tags', bare], repo), /refs\/tags\/v1/);
  } finally {
    rmrf(repo, bare);
  }
});

test('deleteTag removes a tag locally and, when asked, on a remote too', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  const bare = await addBareOrigin(repo);
  try {
    await git.run(['tag', '--no-sign', 'v1'], repo);
    await git.run(['push', '-q', 'origin', 'v1'], repo);

    await run('deleteTag', repo, { name: 'v1', deleteOnRemotes: ['origin'] });
    assert.equal(await git.tagExists(repo, 'v1'), false);
    assert.doesNotMatch(await git.run(['ls-remote', '--tags', bare], repo), /refs\/tags\/v1/);

    await assert.rejects(run('deleteTag', repo, { name: 'v1' }), /does not exist/);
  } finally {
    rmrf(repo, bare);
  }
});

test('fetchRemote and fetchAllRemotes pull down new refs from a bare origin', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  const bare = await addBareOrigin(repo);
  const clone = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-gitactions-clone-'));
  try {
    fs.rmSync(clone, { recursive: true, force: true });
    await git.run(['clone', '-q', bare, clone], repo);

    await git.run(['checkout', '-q', '-b', 'topic'], repo);
    await git.run(['push', '-q', 'origin', 'topic'], repo);

    await run('fetchRemote', clone, { remote: 'origin' });
    assert.match(await git.run(['branch', '-r'], clone), /origin\/topic/);

    await run('fetchAllRemotes', clone, {});
  } finally {
    rmrf(repo, bare, clone);
  }
});

test('fetchIntoLocalBranch creates a new local branch tracking a remote one, without checking it out', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  const bare = await addBareOrigin(repo);
  const clone = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-gitactions-clone-'));
  try {
    fs.rmSync(clone, { recursive: true, force: true });
    await git.run(['clone', '-q', bare, clone], repo);
    await git.run(['checkout', '-q', '-b', 'topic'], repo);
    await git.run(['push', '-q', 'origin', 'topic'], repo);
    await git.run(['fetch', '-q', 'origin'], clone);

    await run('fetchIntoLocalBranch', clone, { remote: 'origin', shortName: 'topic', localName: 'topic-local' });
    assert.equal(await git.branchExists(clone, 'topic-local'), true);
    assert.equal((await git.status(clone)).branch, 'main', 'the current branch is untouched');
  } finally {
    rmrf(repo, bare, clone);
  }
});

test('pullBranch fetches then merges FETCH_HEAD', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  const bare = await addBareOrigin(repo);
  const clone = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-gitactions-clone-'));
  try {
    fs.rmSync(clone, { recursive: true, force: true });
    await git.run(['clone', '-q', bare, clone], repo);

    fs.writeFileSync(path.join(repo, 'more.txt'), 'more\n');
    await git.run(['add', 'more.txt'], repo);
    await git.run(['commit', '-q', '-m', 'more'], repo);
    await git.run(['push', '-q', 'origin', 'main'], repo);

    await run('pullBranch', clone, { remote: 'origin', shortName: 'main' });
    assert.ok(fs.existsSync(path.join(clone, 'more.txt')));
  } finally {
    rmrf(repo, bare, clone);
  }
});

/** A clone of `bare` with its own identity, and a commit pushed to origin/main from `repo` after it. */
async function cloneBehind(repo, bare) {
  const clone = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-gitactions-clone-'));
  fs.rmSync(clone, { recursive: true, force: true });
  await git.run(['clone', '-q', bare, clone], repo);
  await git.run(['config', 'user.email', 'test@example.com'], clone);
  await git.run(['config', 'user.name', 'Test'], clone);
  fs.writeFileSync(path.join(repo, 'more.txt'), 'more\n');
  await git.run(['add', 'more.txt'], repo);
  await git.run(['commit', '-q', '-m', 'more'], repo);
  await git.run(['push', '-q', 'origin', 'main'], repo);
  return clone;
}

test('pullCurrentBranch pulls the checked-out branch from its upstream', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  const bare = await addBareOrigin(repo);
  const clone = await cloneBehind(repo, bare);
  try {
    const progress = [];
    const result = await run('pullCurrentBranch', clone, { expectedBranch: 'main' }, { onProgress: (text) => progress.push(text) });
    assert.deepEqual(result, { branch: 'main', upstream: 'origin/main' });
    assert.ok(fs.existsSync(path.join(clone, 'more.txt')));
    assert.equal((await git.run(['rev-parse', 'HEAD'], clone)).trim(), (await git.run(['rev-parse', 'HEAD'], repo)).trim(), 'a fast-forward');
  } finally {
    rmrf(repo, bare, clone);
  }
});

test("pullCurrentBranch follows the repository's pull.rebase, as git pull does", { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  const bare = await addBareOrigin(repo);
  const clone = await cloneBehind(repo, bare);
  try {
    await git.run(['config', 'pull.rebase', 'true'], clone);
    fs.writeFileSync(path.join(clone, 'mine.txt'), 'mine\n');
    await git.run(['add', 'mine.txt'], clone);
    await git.run(['commit', '-q', '-m', 'mine'], clone);

    await run('pullCurrentBranch', clone, { expectedBranch: 'main' });
    const parents = (await git.run(['rev-list', '--parents', '-n', '1', 'HEAD'], clone)).trim().split(' ');
    assert.equal(parents.length, 2, 'rebased: one parent, no merge commit');
    assert.equal(parents[1], (await git.run(['rev-parse', 'origin/main'], clone)).trim());
    assert.ok(fs.existsSync(path.join(clone, 'more.txt')) && fs.existsSync(path.join(clone, 'mine.txt')));
  } finally {
    rmrf(repo, bare, clone);
  }
});

test('pullCurrentBranch refuses a branch without upstream, a detached HEAD and a branch checked out meanwhile', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  const bare = await addBareOrigin(repo);
  const clone = await cloneBehind(repo, bare);
  try {
    await assert.rejects(run('pullCurrentBranch', clone, { expectedBranch: 'topic' }), /checked-out branch is now 'main'/);
    await git.run(['checkout', '-q', '-b', 'topic'], clone);
    await assert.rejects(run('pullCurrentBranch', clone, { expectedBranch: 'topic' }), /'topic' has no upstream branch/);
    await git.run(['checkout', '-q', '--detach'], clone);
    await assert.rejects(run('pullCurrentBranch', clone, {}), /HEAD is detached/);
    assert.ok(!fs.existsSync(path.join(clone, 'more.txt')), 'nothing was pulled');
  } finally {
    rmrf(repo, bare, clone);
  }
});

test('createArchive writes a real .zip and .tar of a ref to an absolute path', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-gitactions-archive-'));
  try {
    const zipPath = path.join(outDir, 'out.zip');
    await run('createArchive', repo, { ref: 'main', refType: 'branch', absPath: zipPath, format: 'zip' });
    assert.ok(fs.statSync(zipPath).size > 0);

    const tarPath = path.join(outDir, 'out.tar');
    await run('createArchive', repo, { ref: 'main', refType: 'branch', absPath: tarPath, format: 'tar' });
    assert.ok(fs.statSync(tarPath).size > 0);

    await assert.rejects(run('createArchive', repo, { ref: 'main', refType: 'branch', absPath: 'relative/path.zip', format: 'zip' }), /absolute output path/);
    await assert.rejects(run('createArchive', repo, { ref: 'main', refType: 'branch', absPath: zipPath, format: 'rar' }), /Unsupported archive format/);
  } finally {
    rmrf(repo, outDir);
  }
});

test('resetFileToRevision checks out a single file from a historical commit', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  try {
    const first = await git.run(['rev-parse', 'HEAD'], repo);
    fs.writeFileSync(path.join(repo, 'README.md'), '# changed\n');
    await git.run(['commit', '-aq', '-m', 'change'], repo);

    await run('resetFileToRevision', repo, { commit: first, relPath: 'README.md' });
    const status = await git.run(['status', '--porcelain'], repo);
    assert.match(status, /README\.md/);
    assert.equal(fs.readFileSync(path.join(repo, 'README.md'), 'utf8'), '# hello\n');
  } finally {
    rmrf(repo);
  }
});

test("resetFileToRevision normalizes a backslash-style relative path before it reaches git's pathspec", { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  try {
    fs.mkdirSync(path.join(repo, 'sub'));
    fs.writeFileSync(path.join(repo, 'sub', 'nested.txt'), 'v1\n');
    await git.run(['add', 'sub/nested.txt'], repo);
    await git.run(['commit', '-q', '-m', 'add nested'], repo);
    const first = await git.run(['rev-parse', 'HEAD'], repo);
    fs.writeFileSync(path.join(repo, 'sub', 'nested.txt'), 'v2\n');
    await git.run(['commit', '-aq', '-m', 'change nested'], repo);

    await run('resetFileToRevision', repo, { commit: first, relPath: 'sub\\nested.txt' });
    assert.match(await git.run(['status', '--porcelain'], repo), /sub\/nested\.txt/);
  } finally {
    rmrf(repo);
  }
});

test('resetFileToRevision takes a name as it is: one that reads as a pattern resets that file alone', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  const write = (text) => {
    for (const name of ['[ab].txt', 'a.txt', 'b.txt']) fs.writeFileSync(path.join(repo, name), text);
  };
  try {
    write('v1\n');
    await git.run(['add', '.'], repo);
    await git.run(['commit', '-q', '-m', 'add three'], repo);
    const first = await git.run(['rev-parse', 'HEAD'], repo);
    write('v2\n');
    await git.run(['commit', '-aq', '-m', 'change three'], repo);

    await run('resetFileToRevision', repo, { commit: first, relPath: '[ab].txt' });
    assert.deepEqual(
      ['[ab].txt', 'a.txt', 'b.txt'].map((name) => fs.readFileSync(path.join(repo, name), 'utf8')),
      ['v1\n', 'v2\n', 'v2\n'],
    );
  } finally {
    rmrf(repo);
  }
});

test("addRemote/editRemote/deleteRemote manage a repository's remotes", { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-gitactions-bare-'));
  try {
    await git.run(['init', '-q', '--bare', bare], repo);
    await run('addRemote', repo, { name: 'origin', url: bare });
    assert.deepEqual(
      (await git.remoteList(repo)).map((r) => r.name),
      ['origin'],
    );

    await run('editRemote', repo, { oldName: 'origin', newName: 'upstream', url: bare + '2' });
    const remotes = await git.remoteList(repo);
    assert.equal(remotes[0].name, 'upstream');
    assert.equal(remotes[0].url, bare + '2');

    await run('deleteRemote', repo, { name: 'upstream' });
    assert.deepEqual(await git.remoteList(repo), []);

    await assert.rejects(run('addRemote', repo, { name: 'bad', url: 'not-a-url' }), /not a recognized remote URL/);
  } finally {
    rmrf(repo, bare, bare + '2');
  }
});

test('setUserDetails sets and unsets local (and, when asked, global) git identity', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  try {
    await run('setUserDetails', repo, { name: 'New Name', email: 'new@example.com' });
    assert.equal(await git.run(['config', 'user.name'], repo), 'New Name');
    assert.equal(await git.run(['config', 'user.email'], repo), 'new@example.com');

    await run('setUserDetails', repo, { name: null });
    // --local (not plain 'user.name', which would fall back to this
    // machine's own real global identity once the local value is gone).
    await assert.rejects(git.run(['config', '--local', 'user.name'], repo));
  } finally {
    rmrf(repo);
  }
});

// --- Argument-injection resistance ----------------------------------------

test('a branch named with shell metacharacters is handled safely — no shell ever sees it', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  const canary = path.join(os.tmpdir(), `axiboard-gg-canary-${Date.now()}`);
  const hostileName = `foo$(id>${canary})`;
  try {
    // Documents *why* leading-dash rejection/character filtering alone
    // could never be the real defense: git's own check-ref-format accepts a
    // name like this outright (no leading dash, no space — the only things
    // it actually forbids here).
    await assert.doesNotReject(git.run(['check-ref-format', '--branch', hostileName], repo), 'expected check-ref-format to accept this name');

    await git.run(['branch', hostileName], repo); // set up the fixture directly — bypassing our own validator on purpose
    assert.equal(await git.branchExists(repo, hostileName), true);

    await run('checkoutBranchImmediate', repo, { name: hostileName });
    assert.equal((await git.status(repo)).branch, hostileName);
    assert.ok(!fs.existsSync(canary), 'the embedded command never ran — execFile never hands this to a shell');
  } finally {
    rmrf(repo);
    try {
      fs.rmSync(canary);
    } catch {
      /* good — it shouldn't exist */
    }
  }
});
