// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-actions.ts: the actions that change history or the working tree (revert, drop, merge, rebase, reset, stash).
const srcPaths = require('../testing/paths');
const { haveGit, run, makeRepo, rmrf, stubExecLayer } = require('./helpers/git-actions-rig');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const git = require(srcPaths.file('git'));

/** Holds the *delivery* of the first bare `rev-parse HEAD` result until `deliver()` (the command runs at once and captures
 * the old HEAD; `read` resolves when it has), for a real, concurrent write to land before dropCommit's own re-check. */
function holdFirstRevParseHead() {
  const original = cp.execFile;
  const { promise: read, resolve: wasRead } = Promise.withResolvers();
  const { promise: delivered, resolve: deliver } = Promise.withResolvers();
  let held = false;
  cp.execFile = (...callArgs) => {
    const [, args] = callArgs;
    if (!held && Array.isArray(args) && args[0] === 'rev-parse' && args[1] === 'HEAD') {
      held = true;
      const realCallback = callArgs.pop();
      callArgs.push((...result) => {
        wasRead();
        void delivered.then(() => realCallback(...result));
      });
    }
    return original(...callArgs);
  };
  return {
    read,
    deliver,
    restore: () => {
      cp.execFile = original;
    },
  };
}

test('dropCommit resets the tip to its parent, verifying HEAD has not moved first', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  try {
    const first = await git.run(['rev-parse', 'HEAD'], repo);
    fs.writeFileSync(path.join(repo, 'b.txt'), 'b\n');
    await git.run(['add', 'b.txt'], repo);
    await git.run(['commit', '-q', '-m', 'second'], repo);
    const second = await git.run(['rev-parse', 'HEAD'], repo);

    const result = await run('dropCommit', repo, { commit: second });
    assert.equal(result.mode, 'tip');
    assert.equal(await git.run(['rev-parse', 'HEAD'], repo), first);
  } finally {
    rmrf(repo);
  }
});

test("dropCommit's tip case re-verifies HEAD immediately before resetting, catching a real race", { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  try {
    const second = await (async () => {
      fs.writeFileSync(path.join(repo, 'b.txt'), 'b\n');
      await git.run(['add', 'b.txt'], repo);
      await git.run(['commit', '-q', '-m', 'second'], repo);
      return git.run(['rev-parse', 'HEAD'], repo);
    })();

    const head = holdFirstRevParseHead();
    let dropPromise;
    try {
      // "second" was HEAD when the menu was opened; holding the answer of
      // dropCommit's first internal HEAD check lets this test land a
      // concurrent commit before dropCommit's own re-check runs.
      dropPromise = run('dropCommit', repo, { commit: second });
      await head.read;
      fs.writeFileSync(path.join(repo, 'c.txt'), 'c\n');
      await git.run(['add', 'c.txt'], repo);
      await git.run(['commit', '-q', '-m', 'concurrent'], repo);
      head.deliver();
      await assert.rejects(dropPromise, /repository has changed/);
    } finally {
      head.deliver();
      head.restore();
      await dropPromise.catch(() => {});
    }
    assert.equal(await git.run(['log', '-1', '--pretty=%s'], repo), 'concurrent', 'nothing was reset — the concurrent commit is still HEAD');
  } finally {
    rmrf(repo);
  }
});

test('dropCommit rebases away a mid-history commit with exactly one non-merge child', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  try {
    fs.writeFileSync(path.join(repo, 'b.txt'), 'b\n');
    await git.run(['add', 'b.txt'], repo);
    await git.run(['commit', '-q', '-m', 'to-drop'], repo);
    const toDrop = await git.run(['rev-parse', 'HEAD'], repo);
    fs.writeFileSync(path.join(repo, 'c.txt'), 'c\n');
    await git.run(['add', 'c.txt'], repo);
    await git.run(['commit', '-q', '-m', 'keep-me'], repo);

    const result = await run('dropCommit', repo, { commit: toDrop });
    assert.equal(result.mode, 'rebase');
    const subjects = (await git.run(['log', '--pretty=%s'], repo)).split('\n');
    assert.deepEqual(subjects, ['keep-me', 'init']);
  } finally {
    rmrf(repo);
  }
});

test('dropCommit refuses a commit with more than one child or a merge child', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  try {
    const base = await git.run(['rev-parse', 'HEAD'], repo);
    await git.run(['checkout', '-q', '-b', 'a'], repo);
    fs.writeFileSync(path.join(repo, 'a.txt'), 'a\n');
    await git.run(['add', 'a.txt'], repo);
    await git.run(['commit', '-q', '-m', 'a work'], repo);
    await git.run(['checkout', '-q', 'main'], repo);
    fs.writeFileSync(path.join(repo, 'main2.txt'), 'm\n');
    await git.run(['add', 'main2.txt'], repo);
    await git.run(['commit', '-q', '-m', 'main2'], repo);

    await assert.rejects(run('dropCommit', repo, { commit: base }), /exactly one non-merge child/);
  } finally {
    rmrf(repo);
  }
});

test('dropCommit refuses a root commit even with exactly one non-merge child', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  try {
    const root = await git.run(['rev-parse', 'HEAD'], repo);
    fs.writeFileSync(path.join(repo, 'second.txt'), 'x\n');
    await git.run(['add', 'second.txt'], repo);
    await git.run(['commit', '-q', '-m', 'second'], repo); // root's only child, non-merge

    await assert.rejects(run('dropCommit', repo, { commit: root }), /root commit cannot be dropped/);
  } finally {
    rmrf(repo);
  }
});

test("dropCommit's rebase case refuses a commit that is not an ancestor of the current branch, never touching it", { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  try {
    // 'sidebranch': root -> s1, checked out.
    await git.run(['checkout', '-q', '-b', 'sidebranch'], repo);
    fs.writeFileSync(path.join(repo, 's1.txt'), 's1\n');
    await git.run(['add', 's1.txt'], repo);
    await git.run(['commit', '-q', '-m', 's1'], repo);
    const sidebranchTip = await git.run(['rev-parse', 'HEAD'], repo);

    // 'main': root -> p -> a -> f1 (unrelated to sidebranch); 'a' is the only
    // eligible-by-child-count commit but is nowhere in sidebranch's history.
    await git.run(['checkout', '-q', 'main'], repo);
    fs.writeFileSync(path.join(repo, 'p.txt'), 'p\n');
    await git.run(['add', 'p.txt'], repo);
    await git.run(['commit', '-q', '-m', 'p'], repo);
    fs.writeFileSync(path.join(repo, 'a.txt'), 'a\n');
    await git.run(['add', 'a.txt'], repo);
    await git.run(['commit', '-q', '-m', 'a'], repo);
    const commitA = await git.run(['rev-parse', 'HEAD'], repo);
    await git.run(['checkout', '-q', '-b', 'feature'], repo);
    fs.writeFileSync(path.join(repo, 'f1.txt'), 'f1\n');
    await git.run(['add', 'f1.txt'], repo);
    await git.run(['commit', '-q', '-m', 'f1'], repo); // commitA's only child anywhere

    await git.run(['checkout', '-q', 'sidebranch'], repo);
    await assert.rejects(run('dropCommit', repo, { commit: commitA }), /not on the current branch/);
    assert.equal(await git.run(['rev-parse', 'HEAD'], repo), sidebranchTip, 'sidebranch must be untouched');
    assert.equal(fs.existsSync(path.join(repo, '.git', 'rebase-merge')), false);
    assert.equal(fs.existsSync(path.join(repo, '.git', 'rebase-apply')), false);
  } finally {
    rmrf(repo);
  }
});

test('merge fast-forwards, or creates a merge commit with --no-ff, by ref type', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  try {
    await git.run(['checkout', '-q', '-b', 'ff-branch'], repo);
    fs.writeFileSync(path.join(repo, 'ff.txt'), 'x\n');
    await git.run(['add', 'ff.txt'], repo);
    await git.run(['commit', '-q', '-m', 'ff work'], repo);
    await git.run(['checkout', '-q', 'main'], repo);
    await run('merge', repo, { ref: 'ff-branch', refType: 'branch' });
    assert.ok(fs.existsSync(path.join(repo, 'ff.txt')));

    await git.run(['checkout', '-q', '-b', 'noff-branch'], repo);
    fs.writeFileSync(path.join(repo, 'noff.txt'), 'y\n');
    await git.run(['add', 'noff.txt'], repo);
    await git.run(['commit', '-q', '-m', 'noff work'], repo);
    await git.run(['checkout', '-q', 'main'], repo);
    await run('merge', repo, { ref: 'noff-branch', refType: 'branch', noFastForward: true });
    const parents = (await git.run(['rev-parse', 'HEAD^@'], repo)).split('\n').filter(Boolean);
    assert.equal(parents.length, 2, 'a --no-ff merge always creates a merge commit');
  } finally {
    rmrf(repo);
  }
});

test('merge drops --no-ff when squash is also requested, since git rejects that combination outright', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  try {
    await git.run(['checkout', '-q', '-b', 'squash-branch'], repo);
    fs.writeFileSync(path.join(repo, 'squash.txt'), 'x\n');
    await git.run(['add', 'squash.txt'], repo);
    await git.run(['commit', '-q', '-m', 'squash work'], repo);
    await git.run(['checkout', '-q', 'main'], repo);

    // Both dialog checkboxes checked at once — the Merge dialog's own noFastForward
    // default is true, so this is the combination a user hits just by also
    // checking Squash Commits and never touching the (pre-checked) no-ff box.
    await run('merge', repo, { ref: 'squash-branch', refType: 'branch', noFastForward: true, squash: true });
    const parents = (await git.run(['rev-parse', 'HEAD^@'], repo)).split('\n').filter(Boolean);
    assert.equal(parents.length, 1, 'squash never creates a merge commit');
    assert.ok(fs.existsSync(path.join(repo, 'squash.txt')));
  } finally {
    rmrf(repo);
  }
});

test('rebase replays the current branch onto an upstream', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  try {
    await git.run(['checkout', '-q', '-b', 'topic'], repo);
    fs.writeFileSync(path.join(repo, 'topic.txt'), 'x\n');
    await git.run(['add', 'topic.txt'], repo);
    await git.run(['commit', '-q', '-m', 'topic work'], repo);
    await git.run(['checkout', '-q', 'main'], repo);
    fs.writeFileSync(path.join(repo, 'main2.txt'), 'y\n');
    await git.run(['add', 'main2.txt'], repo);
    await git.run(['commit', '-q', '-m', 'main2'], repo);
    await git.run(['checkout', '-q', 'topic'], repo);

    await run('rebase', repo, { upstream: 'main', refType: 'branch' });
    const parents = (await git.run(['rev-parse', 'HEAD^@'], repo)).split('\n').filter(Boolean);
    assert.equal(parents.length, 1);
    assert.equal(await git.run(['log', '-1', '--pretty=%s', 'HEAD~1'], repo), 'main2');
  } finally {
    rmrf(repo);
  }
});

test('rebaseInteractive never spawns a process or writes to a terminal — only a display string', { skip: !haveGit && 'git not installed' }, async () => {
  const stub = stubExecLayer();
  try {
    const result = await run('rebaseInteractive', '/some/repo', { upstream: 'main', refType: 'branch' });
    assert.equal(result.command, 'git rebase -i refs/heads/main');
    assert.equal(stub.calls.length, 0);
  } finally {
    stub.restore();
  }
});

test('rebaseInteractive quotes a ref a shell would read as more than one plain word', { skip: !haveGit && 'git not installed' }, async () => {
  const stub = stubExecLayer();
  try {
    const command = async (upstream) => (await run('rebaseInteractive', '/some/repo', { upstream, refType: 'branch' })).command;
    assert.equal(await command('main'), 'git rebase -i refs/heads/main');
    assert.equal(await command('feat/a-b_c.1+x@y'), 'git rebase -i refs/heads/feat/a-b_c.1+x@y');
    assert.equal(await command('x$(id)'), "git rebase -i 'refs/heads/x$(id)'");
    assert.equal(await command('a;b|c&d`e`'), "git rebase -i 'refs/heads/a;b|c&d`e`'");
    assert.equal(await command("it's"), "git rebase -i 'refs/heads/it'\\''s'");
    assert.equal(stub.calls.length, 0);
  } finally {
    stub.restore();
  }
});

test('resetToCommit supports soft/mixed/hard and rejects an invalid mode', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  try {
    const first = await git.run(['rev-parse', 'HEAD'], repo);
    fs.writeFileSync(path.join(repo, 'b.txt'), 'b\n');
    await git.run(['add', 'b.txt'], repo);
    await git.run(['commit', '-q', '-m', 'second'], repo);

    await run('resetToCommit', repo, { commit: first, mode: 'soft' });
    assert.equal(await git.run(['rev-parse', 'HEAD'], repo), first);
    assert.ok((await git.run(['diff', '--cached', '--name-only'], repo)).includes('b.txt'), 'soft reset keeps the change staged');

    await assert.rejects(run('resetToCommit', repo, { commit: first, mode: 'nonsense' }), /Invalid reset mode/);
  } finally {
    rmrf(repo);
  }
});

test('resetUncommitted discards working-tree changes with --hard', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  try {
    fs.writeFileSync(path.join(repo, 'README.md'), '# dirty\n');
    await run('resetUncommitted', repo, { mode: 'hard' });
    assert.equal(fs.readFileSync(path.join(repo, 'README.md'), 'utf8'), '# hello\n');
  } finally {
    rmrf(repo);
  }
});

test('cleanUntracked removes untracked files, and directories only when asked', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  try {
    fs.writeFileSync(path.join(repo, 'loose.txt'), 'x\n');
    fs.mkdirSync(path.join(repo, 'loose-dir'));
    fs.writeFileSync(path.join(repo, 'loose-dir', 'inner.txt'), 'y\n');

    await run('cleanUntracked', repo, { removeDirectories: false });
    assert.ok(!fs.existsSync(path.join(repo, 'loose.txt')));
    assert.ok(fs.existsSync(path.join(repo, 'loose-dir')), 'directories are kept without -d');

    await run('cleanUntracked', repo, { removeDirectories: true });
    assert.ok(!fs.existsSync(path.join(repo, 'loose-dir')));
  } finally {
    rmrf(repo);
  }
});

test('stashPush/Apply/Pop/Drop round-trip a working-tree change', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  try {
    fs.writeFileSync(path.join(repo, 'README.md'), '# stashed\n');
    await run('stashPush', repo, { message: 'wip' });
    assert.equal(fs.readFileSync(path.join(repo, 'README.md'), 'utf8'), '# hello\n');

    await run('stashApply', repo, { stashRef: 'stash@{0}' });
    assert.equal(fs.readFileSync(path.join(repo, 'README.md'), 'utf8'), '# stashed\n');

    await run('stashDrop', repo, { stashRef: 'stash@{0}' });
    assert.equal((await git.stashList(repo)).length, 0);

    fs.writeFileSync(path.join(repo, 'README.md'), '# stashed again\n');
    await run('stashPush', repo, {});
    await run('stashPop', repo, { stashRef: 'stash@{0}' });
    assert.equal(fs.readFileSync(path.join(repo, 'README.md'), 'utf8'), '# stashed again\n');
    assert.equal((await git.stashList(repo)).length, 0);
  } finally {
    rmrf(repo);
  }
});

test('stashCreateBranch builds a new branch from a stash', { skip: !haveGit && 'git not installed' }, async () => {
  const repo = await makeRepo();
  try {
    fs.writeFileSync(path.join(repo, 'README.md'), '# stashed\n');
    await run('stashPush', repo, {});
    await run('stashCreateBranch', repo, { name: 'from-stash', stashRef: 'stash@{0}' });
    assert.equal((await git.status(repo)).branch, 'from-stash');
    assert.equal(fs.readFileSync(path.join(repo, 'README.md'), 'utf8'), '# stashed\n');
    assert.equal((await git.stashList(repo)).length, 0, 'stash branch also drops the stash');
  } finally {
    rmrf(repo);
  }
});
