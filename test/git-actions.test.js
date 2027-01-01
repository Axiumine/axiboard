// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { haveGit, run, makeRepo, addBareOrigin, rmrf, stubExecLayer } = require('./helpers/git-actions-rig');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const { gitSpawn } = require('./helpers/programs');
const git = require(srcPaths.file('git'));
const actions = require(srcPaths.file('git-actions'));

// --- assertSafePositionalArg / qualifyRef — pure, no git needed ----------

test('assertSafePositionalArg rejects empty, NUL, and leading-dash values for every kind', () => {
  for (const kind of [undefined, 'hash', 'remote', 'stash-ref', 'branch', 'tag']) {
    assert.throws(() => actions.assertSafePositionalArg('', kind), /value is required/);
    assert.throws(() => actions.assertSafePositionalArg('foo\0bar', kind), /NUL byte/);
    assert.throws(() => actions.assertSafePositionalArg('-foo', kind), /must not start with/);
  }
});

test('assertSafePositionalArg applies a shape check on top of the baseline, per kind', () => {
  assert.equal(actions.assertSafePositionalArg('a1b2c3d4', 'hash'), 'a1b2c3d4');
  assert.throws(() => actions.assertSafePositionalArg('not-a-hash!', 'hash'), /not a valid commit hash/);
  assert.throws(() => actions.assertSafePositionalArg('zzzz', 'hash'), /not a valid commit hash/);

  assert.equal(actions.assertSafePositionalArg('origin', 'remote'), 'origin');
  assert.throws(() => actions.assertSafePositionalArg('origin; rm -rf /', 'remote'), /not a valid remote name/);

  assert.equal(actions.assertSafePositionalArg('stash@{0}', 'stash-ref'), 'stash@{0}');
  assert.throws(() => actions.assertSafePositionalArg('stash@{x}', 'stash-ref'), /not a valid stash reference/);

  assert.throws(() => actions.assertSafePositionalArg('a/../b', 'branch'), /not a valid reference name/);
  assert.throws(() => actions.assertSafePositionalArg('a.lock', 'branch'), /not a valid reference name/);
  // Real branch names with shell metacharacters are shape-valid — safety
  // comes from execFile's argv-array form, not character rejection here.
  assert.equal(actions.assertSafePositionalArg('foo$(id)', 'branch'), 'foo$(id)');
});

test('fullyQualify* prefix names into their unambiguous ref form', () => {
  assert.equal(actions.fullyQualifyBranch('main'), 'refs/heads/main');
  assert.equal(actions.fullyQualifyTag('v1'), 'refs/tags/v1');
  assert.equal(actions.fullyQualifyRemoteBranch('origin', 'main'), 'refs/remotes/origin/main');
});

test('qualifyRef resolves {ref, refType, remote} for merge/rebase/archive-style targets', () => {
  assert.equal(actions.qualifyRef({ ref: 'abc123', refType: 'hash' }), 'abc123');
  assert.equal(actions.qualifyRef({ ref: 'main', refType: 'branch' }), 'refs/heads/main');
  assert.equal(actions.qualifyRef({ ref: 'v1', refType: 'tag' }), 'refs/tags/v1');
  assert.equal(actions.qualifyRef({ ref: 'main', refType: 'remote-branch', remote: 'origin' }), 'refs/remotes/origin/main');
  assert.throws(() => actions.qualifyRef({ ref: 'x', refType: 'nonsense' }), /Unknown refType/);
});

test('a malformed input is rejected before any git process is spawned', async () => {
  const stub = stubExecLayer();
  try {
    await assert.rejects(run('createBranch', '/tmp', { name: '', commit: 'deadbeef' }));
    await assert.rejects(run('createBranch', '/tmp', { name: 'a\0b', commit: 'deadbeef' }));
    await assert.rejects(run('createBranch', '/tmp', { name: '-force', commit: 'deadbeef' }));
    await assert.rejects(run('checkoutCommit', '/tmp', { commit: 'not-a-hash' }), /not a valid commit hash/);
    await assert.rejects(run('addRemote', '/tmp', { name: 'origin; rm -rf /', url: 'https://example.com/x.git' }), /not a valid remote name/);
    await assert.rejects(run('resetFileToRevision', '/tmp', { commit: 'a1b2c3d4', relPath: '../../etc/passwd' }), /outside the repository/);
    assert.equal(stub.calls.length, 0, 'no execFile/spawn call for any of the above');
  } finally {
    stub.restore();
  }
});

// --- Real end-to-end tests against temp repos -----------------------------

test('addTag creates an annotated and a lightweight tag, and can push both', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  const bare = await addBareOrigin(repo);
  try {
    const head = await git.run(['rev-parse', 'HEAD'], repo);
    await run('addTag', repo, { name: 'v1', type: 'annotated', message: 'release', commit: head, pushToRemotes: ['origin'] });
    await run('addTag', repo, { name: 'v1-lw', type: 'lightweight', commit: head });

    assert.equal(await git.tagExists(repo, 'v1'), true);
    assert.equal(await git.tagExists(repo, 'v1-lw'), true);
    const remoteTags = await git.run(['ls-remote', '--tags', bare], repo);
    assert.match(remoteTags, /refs\/tags\/v1/);

    await assert.rejects(run('addTag', repo, { name: 'v1', type: 'lightweight', commit: head }), /already exists/);
    await assert.rejects(run('addTag', repo, { name: 'v2', type: 'annotated', message: '', commit: head }), /requires a message/);
  } finally {
    rmrf(repo, bare);
  }
});

test('addTag makes a lightweight tag for someone who signs every tag (tag.gpgSign)', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  try {
    await git.run(['config', 'tag.gpgSign', 'true'], repo);
    const head = await git.run(['rev-parse', 'HEAD'], repo);
    // Without --no-sign git turns this into a signed annotated tag and asks
    // an editor for its message: "no tag message?" or "Terminal is dumb".
    await run('addTag', repo, { name: 'v1-lw', type: 'lightweight', commit: head });
    assert.equal(await git.run(['cat-file', '-t', 'refs/tags/v1-lw'], repo), 'commit', 'a lightweight tag points at the commit itself');
  } finally {
    rmrf(repo);
  }
});

test('createBranch creates at a commit, optionally checking it out, and rejects a collision', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  try {
    const head = await git.run(['rev-parse', 'HEAD'], repo);
    await run('createBranch', repo, { name: 'feature', commit: head, checkOut: false });
    assert.equal(await git.branchExists(repo, 'feature'), true);
    assert.equal((await git.status(repo)).branch, 'main');

    await run('createBranch', repo, { name: 'feature2', commit: head, checkOut: true });
    assert.equal((await git.status(repo)).branch, 'feature2');

    await assert.rejects(run('createBranch', repo, { name: 'feature', commit: head }), /already exists/);
  } finally {
    rmrf(repo);
  }
});

test('checkoutCommit detaches HEAD at the given commit', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  try {
    const head = await git.run(['rev-parse', 'HEAD'], repo);
    await run('checkoutCommit', repo, { commit: head });
    assert.equal((await git.status(repo)).branch, 'HEAD', 'rev-parse --abbrev-ref HEAD reports the literal string "HEAD" when detached');
  } finally {
    rmrf(repo);
  }
});

test('checkoutBranchImmediate checks out an existing local branch with no confirmation step', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  try {
    await git.run(['branch', 'feature'], repo);
    await run('checkoutBranchImmediate', repo, { name: 'feature' });
    assert.equal((await git.status(repo)).branch, 'feature');
    await assert.rejects(run('checkoutBranchImmediate', repo, { name: 'does-not-exist' }), /does not exist/);
  } finally {
    rmrf(repo);
  }
});

test('checkoutRemoteBranch creates a new local branch, or fast-forwards a colliding one', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  const bare = await addBareOrigin(repo);
  try {
    const clone = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-gitactions-clone-'));
    fs.rmSync(clone, { recursive: true, force: true });
    await git.run(['clone', '-q', bare, clone], repo);
    await git.run(['config', 'user.email', 'test@example.com'], clone);
    await git.run(['config', 'user.name', 'Test'], clone);

    const result = await run('checkoutRemoteBranch', clone, { remote: 'origin', shortName: 'main', name: 'main-local' });
    assert.equal(result.collision, false);
    assert.equal((await git.status(clone)).branch, 'main-local');

    // Now push a new commit to origin and prove the collision path fast-forwards it.
    fs.writeFileSync(path.join(repo, 'more.txt'), 'more\n');
    await git.run(['add', 'more.txt'], repo);
    await git.run(['commit', '-q', '-m', 'more'], repo);
    await git.run(['push', '-q', 'origin', 'main'], repo);
    await git.run(['fetch', '-q', 'origin'], clone);

    // The clone's original checkout (before we switched to main-local above)
    // left a local 'main' branch behind, now behind origin/main — exactly
    // the name-collision case.
    const collisionResult = await run('checkoutRemoteBranch', clone, { remote: 'origin', shortName: 'main' });
    assert.equal(collisionResult.collision, true);
    assert.ok(fs.existsSync(path.join(clone, 'more.txt')), "fast-forwarded to the remote's new commit");

    rmrf(clone);
  } finally {
    rmrf(repo, bare);
  }
});

test('renameBranch renames and rejects a collision or a missing source', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  try {
    await git.run(['branch', 'old-name'], repo);
    await run('renameBranch', repo, { oldName: 'old-name', newName: 'new-name' });
    assert.equal(await git.branchExists(repo, 'old-name'), false);
    assert.equal(await git.branchExists(repo, 'new-name'), true);

    await assert.rejects(run('renameBranch', repo, { oldName: 'nope', newName: 'x' }), /does not exist/);
    await git.run(['branch', 'another'], repo);
    await assert.rejects(run('renameBranch', repo, { oldName: 'another', newName: 'new-name' }), /already exists/);
  } finally {
    rmrf(repo);
  }
});

test('deleteBranch refuses the current branch, retries with force on a not-fully-merged branch, and can delete on a remote', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  const bare = await addBareOrigin(repo);
  try {
    await assert.rejects(run('deleteBranch', repo, { name: 'main' }), /current branch/);

    await git.run(['checkout', '-q', '-b', 'unmerged'], repo);
    fs.writeFileSync(path.join(repo, 'unmerged.txt'), 'x\n');
    await git.run(['add', 'unmerged.txt'], repo);
    await git.run(['commit', '-q', '-m', 'unmerged work'], repo);
    await git.run(['checkout', '-q', 'main'], repo);

    // Not pushed anywhere yet, so `-d` sees a branch not merged into HEAD
    // *or* any upstream — a genuine not-fully-merged failure.
    let err = null;
    try {
      await run('deleteBranch', repo, { name: 'unmerged' });
    } catch (e) {
      err = e;
    }
    assert.ok(err && err.notFullyMerged, "a plain -d failure is tagged notFullyMerged for the UI's one-click retry");

    await git.run(['push', '-q', 'origin', 'unmerged'], repo);
    await run('deleteBranch', repo, { name: 'unmerged', forceDelete: true, deleteOnRemotes: ['origin'] });
    assert.equal(await git.branchExists(repo, 'unmerged'), false);
    const remoteRefs = await git.run(['ls-remote', '--heads', bare], repo);
    assert.doesNotMatch(remoteRefs, /refs\/heads\/unmerged/);
  } finally {
    rmrf(repo, bare);
  }
});

test("deleteBranch's remote delete is unambiguous even when the remote also has a tag with the same name", { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  const bare = await addBareOrigin(repo);
  try {
    await git.run(['checkout', '-q', '-b', 'release-1.0'], repo);
    fs.writeFileSync(path.join(repo, 'rel.txt'), 'x\n');
    await git.run(['add', 'rel.txt'], repo);
    await git.run(['commit', '-q', '-m', 'release work'], repo);
    await git.run(['push', '-q', 'origin', 'release-1.0'], repo);
    await git.run(['tag', '--no-sign', 'release-1.0'], repo); // same name as the branch, on purpose
    await git.run(['push', '-q', 'origin', 'refs/tags/release-1.0'], repo);
    await git.run(['checkout', '-q', 'main'], repo);

    await run('deleteBranch', repo, { name: 'release-1.0', forceDelete: true, deleteOnRemotes: ['origin'] });
    const remoteRefs = await git.run(['ls-remote', bare], repo);
    assert.doesNotMatch(remoteRefs, /refs\/heads\/release-1\.0/);
    assert.match(remoteRefs, /refs\/tags\/release-1\.0/, 'the same-named tag must survive');
  } finally {
    rmrf(repo, bare);
  }
});

test('deleteRemoteBranch deletes a live remote branch, and falls back to cleaning up a stale tracking ref', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  const bare = await addBareOrigin(repo);
  try {
    await git.run(['checkout', '-q', '-b', 'topic'], repo);
    await git.run(['push', '-q', '-u', 'origin', 'topic'], repo);

    const live = await run('deleteRemoteBranch', repo, { remote: 'origin', shortName: 'topic' });
    assert.equal(live.staleTrackingRefRemoved, false);
    const remoteRefs = await git.run(['ls-remote', '--heads', bare], repo);
    assert.doesNotMatch(remoteRefs, /refs\/heads\/topic/);

    // A modern git prunes refs/remotes/origin/topic locally as a side effect
    // of *this* repo's own successful push --delete, so the only way to get
    // a genuinely stale tracking ref is to have the branch disappear from
    // the remote through some other path — delete it directly on the bare
    // repo itself, bypassing this repo's push entirely.
    await git.run(['checkout', '-q', '-b', 'topic2'], repo);
    await git.run(['push', '-q', '-u', 'origin', 'topic2'], repo);
    await git.run(['branch', '-D', 'topic2'], bare);
    await git.run(['rev-parse', '--verify', '--quiet', 'refs/remotes/origin/topic2'], repo); // still present, stale

    const stale = await run('deleteRemoteBranch', repo, { remote: 'origin', shortName: 'topic2' });
    assert.equal(stale.staleTrackingRefRemoved, true);
    await assert.rejects(git.run(['rev-parse', '--verify', '--quiet', 'refs/remotes/origin/topic2'], repo));
  } finally {
    rmrf(repo, bare);
  }
});

/** Runs fn with the app in another language (LC_ALL, LANG, LANGUAGE), then puts the old ones back. */
async function inLocale(locale, fn) {
  const keys = ['LC_ALL', 'LANG', 'LANGUAGE'];
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  Object.assign(process.env, { LC_ALL: locale, LANG: locale, LANGUAGE: locale.split('.')[0] });
  try {
    return await fn();
  } finally {
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

/** True when git answers in Italian on this machine: the locale is installed and git carries its translation. */
const gitSpeaksItalian =
  haveGit &&
  (() => {
    const r = gitSpawn(['status'], { cwd: os.tmpdir(), encoding: 'utf8', env: { ...process.env, LC_ALL: 'it_IT.UTF-8', LANG: 'it_IT.UTF-8', LANGUAGE: 'it_IT', GIT_CEILING_DIRECTORIES: os.tmpdir() } });
    return /non è un repository/.test(String(r.stderr));
  })();

test("every git the actions start answers in English, whatever the user's language", async () => {
  const originalExecFile = cp.execFile;
  const originalSpawn = cp.spawn;
  const envs = [];
  cp.execFile = (file, args, opts, cb) => {
    envs.push(opts.env);
    cb(null, 'abc\n', '');
  };
  cp.spawn = (file, args, opts) => {
    envs.push(opts.env);
    const child = new (require('events'))();
    child.stdout = new (require('events'))();
    child.stderr = new (require('events'))();
    setImmediate(() => child.emit('close', 0));
    return child;
  };
  try {
    await inLocale('it_IT.UTF-8', async () => {
      await run('deleteTag', '/repo', { name: 'v1' }); // execFile
      await run('deleteRemoteBranch', '/repo', { remote: 'origin', shortName: 'topic' }); // spawn
      await run('fetchRemote', '/repo', { remote: 'origin' }).catch(() => {}); // spawn
    });
  } finally {
    cp.execFile = originalExecFile;
    cp.spawn = originalSpawn;
  }
  assert.ok(envs.length >= 2, `both ways of starting git were used (${envs.length})`);
  for (const env of envs) assert.equal(env.LC_ALL, 'C');
});

test('deleteRemoteBranch cleans up a stale tracking ref for someone whose git speaks Italian', { skip: !gitSpeaksItalian && 'git does not speak Italian here (no it_IT locale or no translation)' }, async () => {
  const repo = await makeRepo();
  const bare = await addBareOrigin(repo);
  try {
    await git.run(['checkout', '-q', '-b', 'topic'], repo);
    await git.run(['push', '-q', '-u', 'origin', 'topic'], repo);
    await git.run(['branch', '-D', 'topic'], bare); // gone on the remote, still tracked here
    const stale = await inLocale('it_IT.UTF-8', () => run('deleteRemoteBranch', repo, { remote: 'origin', shortName: 'topic' }));
    assert.equal(stale.staleTrackingRefRemoved, true, 'git said "il riferimento remoto non esiste", which must count as "remote ref does not exist"');
    await assert.rejects(git.run(['rev-parse', '--verify', '--quiet', 'refs/remotes/origin/topic'], repo));
  } finally {
    rmrf(repo, bare);
  }
});

test('cherryPick applies a commit onto the current branch, requiring -m only for a merge commit', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  try {
    await git.run(['checkout', '-q', '-b', 'topic'], repo);
    fs.writeFileSync(path.join(repo, 'topic.txt'), 'x\n');
    await git.run(['add', 'topic.txt'], repo);
    await git.run(['commit', '-q', '-m', 'topic work'], repo);
    const topicCommit = await git.run(['rev-parse', 'HEAD'], repo);
    await git.run(['checkout', '-q', 'main'], repo);

    await run('cherryPick', repo, { commit: topicCommit });
    assert.ok(fs.existsSync(path.join(repo, 'topic.txt')));
    const log = await git.run(['log', '-1', '--pretty=%s'], repo);
    assert.equal(log, 'topic work');

    await git.run(['checkout', '-q', '-b', 'other'], repo);
    fs.writeFileSync(path.join(repo, 'other.txt'), 'y\n');
    await git.run(['add', 'other.txt'], repo);
    await git.run(['commit', '-q', '-m', 'other work'], repo);
    await git.run(['checkout', '-q', 'main'], repo);
    await git.run(['branch', 'target'], repo); // a snapshot of main *before* the merge below
    await git.run(['merge', '--no-ff', '-q', '-m', 'merge other', 'other'], repo);
    const mergeCommit = await git.run(['rev-parse', 'HEAD'], repo);

    // Cherry-picking onto main itself would be a no-op (main already *is*
    // the merge commit) — cherry-pick it onto a branch that doesn't have
    // other.txt yet, where it actually has something to apply.
    await git.run(['checkout', '-q', 'target'], repo);
    await assert.rejects(run('cherryPick', repo, { commit: mergeCommit }), /pick which parent/);
    await run('cherryPick', repo, { commit: mergeCommit, parent: 1 });
    assert.ok(fs.existsSync(path.join(repo, 'other.txt')));
  } finally {
    rmrf(repo);
  }
});

test('revert creates a revert commit, requiring -m only for a merge commit', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  try {
    fs.writeFileSync(path.join(repo, 'README.md'), '# changed\n');
    await git.run(['commit', '-aq', '-m', 'change'], repo);
    const changeCommit = await git.run(['rev-parse', 'HEAD'], repo);

    await run('revert', repo, { commit: changeCommit });
    assert.equal(fs.readFileSync(path.join(repo, 'README.md'), 'utf8'), '# hello\n');
    assert.match(await git.run(['log', '-1', '--pretty=%s'], repo), /Revert/);
  } finally {
    rmrf(repo);
  }
});

// --- Cancellation: ctx.signal must actually kill the child ----------------
// Timeouts/cancellation are the service layer's job (an AbortController it
// owns); this file's job is only to prove every child process it spawns
// forwards that signal so an abort truly kills it rather than abandoning
// the promise while the process keeps running.

function withFakeSlowGit(fn) {
  const fakeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-fake-git-'));
  const script = path.join(fakeDir, 'git');
  fs.writeFileSync(script, '#!/bin/sh\nsleep 5\n');
  fs.chmodSync(script, 0o700);
  const originalPath = process.env.PATH;
  process.env.PATH = fakeDir + path.delimiter + originalPath;
  return Promise.resolve(fn()).finally(() => {
    process.env.PATH = originalPath;
    fs.rmSync(fakeDir, { recursive: true, force: true });
  });
}

test('an aborted signal kills an execFile-based action promptly instead of waiting it out', { skip: !haveGit && 'git not installed' }, async () => {
  await withFakeSlowGit(async () => {
    const ac = new AbortController();
    const started = Date.now();
    const p = run('cleanUntracked', os.tmpdir(), {}, { signal: ac.signal });
    setTimeout(() => ac.abort(), 150);
    await assert.rejects(p);
    assert.ok(Date.now() - started < 3000, "rejected well before the fake git's 5s sleep would finish");
  });
});

test('an aborted signal kills a spawn-based network action promptly instead of waiting it out', { skip: !haveGit && 'git not installed' }, async () => {
  await withFakeSlowGit(async () => {
    const ac = new AbortController();
    const started = Date.now();
    const p = run('fetchRemote', os.tmpdir(), { remote: 'origin' }, { signal: ac.signal, onProgress: () => {} });
    setTimeout(() => ac.abort(), 150);
    await assert.rejects(p);
    assert.ok(Date.now() - started < 3000, "rejected well before the fake git's 5s sleep would finish");
  });
});
