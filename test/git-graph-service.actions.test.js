// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-graph-service.ts: the graph of a project, the details of commits, actions and the watch of a repository.
const srcPaths = require('../testing/paths');
const { haveGit, makeFakeDb, gitIn, makeRepo, rm, setupService } = require('./helpers/git-graph-service-rig');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const service = require(srcPaths.file('git-graph-service'));
const realGit = require(srcPaths.file('git'));

// --- getProjectGitGraph: payload assembly + paging ---

test('getProjectGitGraph merges refs by hash, marks HEAD, and reports hasMore at the boundary', { skip: !haveGit && 'git not installed' }, async () => {
  setupService();
  const repo = makeRepo();
  try {
    fs.writeFileSync(path.join(repo, 'a.txt'), 'a\n');
    gitIn(repo, 'add', 'a.txt');
    gitIn(repo, 'commit', '-q', '-m', 'second');
    gitIn(repo, 'tag', '-a', 'v1', '-m', 'release');
    gitIn(repo, 'branch', 'feature');

    const full = await service.getProjectGitGraph(repo, { limit: 10 });
    assert.equal(full.ok, true);
    assert.equal(full.hasMore, false);
    assert.ok(full.refs);
    const [head, root] = full.commits.filter((c) => c.kind !== 'uncommitted');
    assert.equal(head.isHead, true);
    assert.ok(head.refs.heads.includes('main'));
    assert.ok(head.refs.tags.includes('v1'));
    assert.ok(head.refs.heads.includes('feature'), 'feature was branched from the current head, not the root');
    assert.equal(root.refs, undefined, 'the root commit has no refs pointing at it');

    const paged = await service.getProjectGitGraph(repo, { limit: 1 });
    assert.equal(paged.hasMore, true);
    assert.equal(paged.commits.length, 1);
  } finally {
    rm(repo);
  }
});

test('getProjectGitGraph with showTags:false strips tags from both the ref set and the commits they were attached to', { skip: !haveGit && 'git not installed' }, async () => {
  setupService();
  const repo = makeRepo();
  try {
    gitIn(repo, 'tag', '-a', 'v1', '-m', 'release');

    const shown = await service.getProjectGitGraph(repo, { limit: 10 });
    assert.deepEqual(
      shown.refs.tags.map((t) => t.name),
      ['v1'],
    );
    assert.ok(shown.commits[0].refs.tags.includes('v1'));

    const hidden = await service.getProjectGitGraph(repo, { limit: 10, showTags: false });
    assert.deepEqual(hidden.refs.tags, []);
    assert.deepEqual(hidden.commits[0].refs.tags, []);
  } finally {
    rm(repo);
  }
});

test('getProjectGitGraph omits refs on an unchanged-filter "Load More" call', { skip: !haveGit && 'git not installed' }, async () => {
  setupService();
  const repo = makeRepo();
  try {
    for (let i = 0; i < 3; i += 1) {
      fs.writeFileSync(path.join(repo, `f${i}.txt`), String(i));
      gitIn(repo, 'add', `f${i}.txt`);
      gitIn(repo, 'commit', '-q', '-m', `commit ${i}`);
    }
    const page1 = await service.getProjectGitGraph(repo, { limit: 2 });
    assert.ok(page1.refs);
    assert.equal(page1.hasMore, true);

    const page2 = await service.getProjectGitGraph(repo, { limit: 2, skip: 2, refsUnchanged: true });
    assert.equal(page2.refs, null);
    assert.equal(page2.commits.length, 2);
  } finally {
    rm(repo);
  }
});

test('getProjectGitGraph reports stashes and uncommitted changes alongside the commit window, without merging them into it', { skip: !haveGit && 'git not installed' }, async () => {
  setupService();
  const repo = makeRepo();
  try {
    fs.writeFileSync(path.join(repo, 'README.md'), '# stashed change\n');
    gitIn(repo, 'stash', 'push', '-q', '-m', 'wip');
    fs.writeFileSync(path.join(repo, 'untracked.txt'), 'dirty\n');

    const payload = await service.getProjectGitGraph(repo, { limit: 10 });
    assert.equal(payload.stashes.length, 1);
    assert.ok(payload.uncommitted);
    assert.equal(payload.uncommitted.changeCount, 1);
    // The renderer does its own equivalent merge from these two fields plus
    // `commits`; if this endpoint merged them in too, every stash and the
    // working-tree row would render twice.
    assert.ok(!payload.commits.some((c) => c.kind === 'uncommitted'));
    assert.ok(!payload.commits.some((c) => c.kind === 'stash'));
  } finally {
    rm(repo);
  }
});

test('getProjectGitGraph degrades gracefully on an empty repo with an unborn HEAD', { skip: !haveGit && 'git not installed' }, async () => {
  setupService();
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-gg-empty-'));
  gitIn(repo, 'init', '-q', '-b', 'main');
  try {
    const payload = await service.getProjectGitGraph(repo, { limit: 10 });
    assert.equal(payload.ok, true);
    assert.deepEqual(
      payload.commits.filter((c) => !c.kind),
      [],
    );
    assert.equal(payload.uncommitted, null);
  } finally {
    rm(repo);
  }
});

// --- Read endpoints: commit/compare/file-at-revision ---

test('getGitGraphCommitDetail returns parents, body, and a files list', { skip: !haveGit && 'git not installed' }, async () => {
  setupService();
  const repo = makeRepo();
  try {
    fs.writeFileSync(path.join(repo, 'README.md'), '# changed\n');
    gitIn(repo, 'commit', '-q', '-am', 'second\n\nBody line');
    const hash = gitIn(repo, 'rev-parse', 'HEAD');
    const { commit, files } = await service.getGitGraphCommitDetail(repo, hash);
    assert.equal(commit.subject, 'second');
    assert.match(commit.body, /Body line/);
    assert.equal(commit.parents.length, 1);
    assert.equal(files.length, 1);
    assert.equal(files[0].path, 'README.md');
    assert.equal(files[0].status, 'modified');
  } finally {
    rm(repo);
  }
});

test('getGitGraphCommitDetail rejects a malformed hash before running anything', { skip: !haveGit && 'git not installed' }, async () => {
  setupService();
  const repo = makeRepo();
  try {
    await assert.rejects(service.getGitGraphCommitDetail(repo, '-not-a-hash'), /not a valid|must not start/);
    await assert.rejects(service.getGitGraphCommitDetail(repo, 'zz'), /not a valid/);
  } finally {
    rm(repo);
  }
});

test('getGitGraphFileDiffBetween reads a blob from a revision and from the working tree', { skip: !haveGit && 'git not installed' }, async () => {
  setupService();
  const repo = makeRepo();
  try {
    const firstHash = gitIn(repo, 'rev-parse', 'HEAD');
    fs.writeFileSync(path.join(repo, 'README.md'), '# working tree version\n');
    const result = await service.getGitGraphFileDiffBetween(repo, firstHash, null, 'README.md');
    assert.match(result.oldContent, /# hello/);
    assert.match(result.newContent, /working tree version/);
  } finally {
    rm(repo);
  }
});

test('getGitGraphCompareDetail against the working tree includes untracked files, not just tracked changes', { skip: !haveGit && 'git not installed' }, async () => {
  setupService();
  const repo = makeRepo();
  try {
    const headHash = gitIn(repo, 'rev-parse', 'HEAD');
    fs.writeFileSync(path.join(repo, 'README.md'), '# changed\n'); // tracked, unstaged change
    fs.writeFileSync(path.join(repo, 'new-file.txt'), 'line one\nline two\n'); // untracked

    const { files } = await service.getGitGraphCompareDetail(repo, headHash, null);
    const untracked = files.find((f) => f.path === 'new-file.txt');
    assert.ok(untracked, 'an untracked file must still appear in the Uncommitted Changes file list');
    assert.equal(untracked.status, 'untracked');
    assert.equal(untracked.insertions, 2);
    assert.ok(
      files.some((f) => f.path === 'README.md'),
      'the tracked change is still reported alongside it',
    );
  } finally {
    rm(repo);
  }
});

test('getGitGraphFileAtRevision refuses a path that escapes the repository', { skip: !haveGit && 'git not installed' }, async () => {
  setupService();
  const repo = makeRepo();
  try {
    const hash = gitIn(repo, 'rev-parse', 'HEAD');
    await assert.rejects(service.getGitGraphFileAtRevision(repo, hash, '../outside.txt'), /outside the repository/);
  } finally {
    rm(repo);
  }
});

test('getGitGraphRemotes and getGitGraphTagDetails read real repo state', { skip: !haveGit && 'git not installed' }, async () => {
  setupService();
  const repo = makeRepo();
  const remoteRepo = makeRepo('axiboard-gg-remote-');
  try {
    gitIn(repo, 'remote', 'add', 'origin', remoteRepo);
    const { remotes } = await service.getGitGraphRemotes(repo);
    assert.equal(remotes.length, 1);
    assert.equal(remotes[0].name, 'origin');

    gitIn(repo, 'tag', '-a', 'v1', '-m', 'first release');
    const { tag } = await service.getGitGraphTagDetails(repo, 'v1');
    assert.equal(tag.name, 'v1');
    assert.match(tag.message, /first release/);
    assert.ok(tag.commitHash);
  } finally {
    rm(remoteRepo);
    rm(repo);
  }
});

// --- Mutating action dispatcher: whitelist lookup, concurrency, timeout, cancel ---

test('runGitGraphAction rejects an unrecognized actionId before running anything', async () => {
  setupService({ gitActions: { ACTIONS: {} } });
  const result = await service.runGitGraphAction('/tmp/whatever', 'notARealAction', {});
  assert.match(result.error, /Unknown git graph action/);
});

test('runGitGraphAction serializes mutating actions per repo', async () => {
  let started = 0;
  setupService({
    gitActions: {
      ACTIONS: {
        slowNoop: {
          run: async (repoPath, params, { signal }) => {
            started += 1;
            await new Promise((resolve, reject) => {
              const t = setTimeout(resolve, 40);
              signal.addEventListener('abort', () => {
                clearTimeout(t);
                reject(new Error('aborted'));
              });
            });
            return { didSomething: true };
          },
        },
      },
    },
  });
  const first = service.runGitGraphAction('/repo/a', 'slowNoop', {});
  const second = await service.runGitGraphAction('/repo/a', 'slowNoop', {});
  assert.match(second.error, /already running/);
  const firstResult = await first;
  assert.equal(firstResult.ok, true);
  assert.equal(started, 1, 'the second call never actually ran the action');
});

test('runGitGraphAction times out a hung action and kills it via the abort signal', async () => {
  setupService({
    actionTimeoutMs: 30,
    gitActions: {
      ACTIONS: {
        hangs: {
          run: (repoPath, params, { signal }) =>
            new Promise((resolve, reject) => {
              signal.addEventListener('abort', () => reject(new Error('killed')));
            }),
        },
      },
    },
  });
  const result = await service.runGitGraphAction('/repo/b', 'hangs', {});
  assert.match(result.error, /timed out/);
});

test('cancelGitGraphAction cancels an in-flight action', async () => {
  setupService();
  // Re-init the singleton with a cancellable action.
  service.init({
    db: makeFakeDb(),
    log: { info() {}, error() {} },
    git: realGit,
    actionTimeoutMs: 5000,
    gitActions: {
      ACTIONS: {
        cancellable: {
          run: (repoPath, params, { signal }) =>
            new Promise((resolve, reject) => {
              signal.addEventListener('abort', () => reject(new Error('killed')));
            }),
        },
      },
    },
  });
  const pending = service.runGitGraphAction('/repo/c', 'cancellable', {});
  await new Promise((resolve) => setTimeout(resolve, 10));
  const cancelResult = service.cancelGitGraphAction('/repo/c', 'cancellable');
  assert.equal(cancelResult.cancelled, true);
  const result = await pending;
  assert.match(result.error, /cancelled/);
});

test('cancelGitGraphAction is a no-op when nothing is running for that repo', () => {
  setupService();
  const result = service.cancelGitGraphAction('/repo/nothing-running', 'whatever');
  assert.equal(result.cancelled, false);
});

test('an action progress callback is forwarded as a git-graph-action-progress event', async () => {
  const { events } = setupService({
    gitActions: {
      ACTIONS: {
        withProgress: {
          run: async (repoPath, params, { onProgress }) => {
            onProgress('halfway');
            return { ok: true };
          },
        },
      },
    },
  });
  await service.runGitGraphAction('/repo/d', 'withProgress', {});
  const progressEvents = events.filter((e) => e.channel === 'git-graph-action-progress');
  assert.equal(progressEvents.length, 1);
  assert.equal(progressEvents[0].args[0].text, 'halfway');
  assert.equal(progressEvents[0].args[0].actionId, 'withProgress');
});

test('a service given no send drops what it would tell, and the action still ends', async () => {
  const gitActions = {
    ACTIONS: {
      withProgress: {
        run: async (repoPath, params, { onProgress }) => {
          onProgress('halfway');
          return { done: true };
        },
      },
    },
  };
  const { events } = setupService({ gitActions });
  service.init({ db: makeFakeDb(), log: { info() {}, error() {} }, git: realGit, gitActions });
  assert.deepEqual(await service.runGitGraphAction('/repo/quiet', 'withProgress', {}), { ok: true, done: true });
  assert.deepEqual(events, [], 'nothing reaches the send of an earlier init');
});

test('runGitGraphAction reports "unavailable" cleanly when git-actions.js has not landed yet', async () => {
  service.init({ db: makeFakeDb(), log: { info() {}, error() {} }, git: realGit, gitActions: null });
  // Force the real (lazy) require path, which will fail until git-actions.js exists.
  const result = await service.runGitGraphAction('/repo/e', 'anything', {});
  assert.ok(result.error);
});

// --- Repo-change watcher ---

test('ensureRepoWatch fires git-graph-repo-changed after HEAD moves, debounced', { skip: !haveGit && 'git not installed' }, async () => {
  const { events } = setupService({ repoWatchPollMs: 20, repoWatchDebounceMs: 15 });
  const repo = makeRepo();
  try {
    await service.ensureRepoWatch(repo);
    await new Promise((resolve) => setTimeout(resolve, 60)); // let the baseline fingerprint settle
    fs.writeFileSync(path.join(repo, 'b.txt'), 'b\n');
    gitIn(repo, 'add', 'b.txt');
    gitIn(repo, 'commit', '-q', '-m', 'moves HEAD');
    await new Promise((resolve) => setTimeout(resolve, 150));
    const changed = events.filter((e) => e.channel === 'git-graph-repo-changed' && e.args[0] === repo);
    assert.ok(changed.length >= 1, 'expected at least one repo-changed event');
  } finally {
    service.stopRepoWatch(repo);
    rm(repo);
  }
});

test('stopRepoWatch/stopAllRepoWatches actually stop polling (no more events after stop)', { skip: !haveGit && 'git not installed' }, async () => {
  const { events } = setupService({ repoWatchPollMs: 15, repoWatchDebounceMs: 10 });
  const repo = makeRepo();
  try {
    await service.ensureRepoWatch(repo);
    await new Promise((resolve) => setTimeout(resolve, 40));
    service.stopRepoWatch(repo);
    const before = events.length;
    fs.writeFileSync(path.join(repo, 'c.txt'), 'c\n');
    gitIn(repo, 'add', 'c.txt');
    gitIn(repo, 'commit', '-q', '-m', 'after stop');
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.equal(events.length, before, 'no new events after the watch was stopped');
  } finally {
    rm(repo);
  }
});

test('the Uncommitted Changes row keeps the first path whole when its change is not staged', { skip: !haveGit && 'git not installed' }, async () => {
  setupService();
  const repo = makeRepo();
  try {
    // " M README.md" is the first status record: a trimmed output read it as "EADME.md".
    fs.appendFileSync(path.join(repo, 'README.md'), 'more\n');
    fs.writeFileSync(path.join(repo, 'new.txt'), 'new\n');
    const result = await service.getProjectGitGraph(repo, {});
    assert.deepEqual(
      result.uncommitted.changes.map((c) => `${c.path}:${c.status}`),
      ['README.md:modified', 'new.txt:untracked'],
    );
    assert.equal(result.uncommitted.changeCount, 2);
  } finally {
    rm(repo);
  }
});

test('a change in the working tree alone refreshes an open graph, once per new status', { skip: (!haveGit && 'git not installed') || (!['darwin', 'win32'].includes(process.platform) && 'recursive fs.watch only on macOS and Windows') }, async () => {
  const { events } = setupService({ repoWatchPollMs: 20, repoWatchDebounceMs: 15, repoWatchStatusDebounceMs: 30 });
  const repo = makeRepo();
  try {
    await service.ensureRepoWatch(repo);
    await new Promise((resolve) => setTimeout(resolve, 150)); // the baseline status
    fs.writeFileSync(path.join(repo, 'draft.txt'), 'draft\n');
    await new Promise((resolve) => setTimeout(resolve, 600));
    const tree = () => events.filter((e) => e.channel === 'git-graph-repo-changed' && e.args[0] === repo && e.args[1]?.workingTree);
    assert.equal(tree().length, 1, 'a new untracked file is a new status');
    fs.appendFileSync(path.join(repo, 'draft.txt'), 'again\n');
    await new Promise((resolve) => setTimeout(resolve, 600));
    assert.equal(tree().length, 1, 'editing it again leaves the status as it was: no refresh');
  } finally {
    service.stopRepoWatch(repo);
    rm(repo);
  }
});
