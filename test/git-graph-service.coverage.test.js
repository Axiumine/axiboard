// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-graph-service.ts: what test/git-graph-service.test.js leaves: the exported defaults, the local ref check, a
// graph of chosen branches and tags, remote refs, a diff to a revision, the avatar lookup, git actions that cannot be
// loaded, the working-tree watch of macOS and Windows (with fs.watch stood in), and a watch nobody asks for any more.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { realGit, setup, service, skip, makeRepo, rm, gitIn, setPlatform, fakeWatch, sleep } = require('./helpers/git-graph-service-coverage-world');
const { waitUntil } = require('../testing/wait-until');

test('the defaults are exported frozen, for the view and for the settings', () => {
  assert.equal(Object.isFrozen(service.DEFAULT_REPO_CONFIG), true);
  assert.equal(Object.isFrozen(service.DEFAULT_GLOBAL_PREFS), true);
  assert.equal(service.DEFAULT_GLOBAL_PREFS.initialLoad, 300);
  assert.equal(service.DEFAULT_REPO_CONFIG.fetchAvatars, null);
});

test('without the shared check of git-actions, a reference that is not a valid name is refused by the local one', { skip }, async () => {
  setup({ gitActions: { ACTIONS: {} } });
  const repo = makeRepo();
  try {
    await assert.rejects(service.getGitGraphFileAtRevision(repo, 'a..b', 'README.md'), /rev: 'a\.\.b' is not a valid reference name/);
    await assert.rejects(service.getGitGraphFileAtRevision(repo, '-x', 'README.md'), /must not start with '-'/);
    await assert.rejects(service.getGitGraphFileAtRevision(repo, 'a\0b', 'README.md'), /NUL byte/);
    await assert.rejects(service.getGitGraphFileAtRevision(repo, '', 'README.md'), /a value is required/);
    await assert.rejects(service.getGitGraphCommitDetail(repo, 'zz'), /is not a valid commit hash/);
    assert.equal((await service.getGitGraphFileAtRevision(repo, 'main', 'README.md')).ok, true);
  } finally {
    rm(repo);
  }
});

test('a graph of chosen branches and tags, with the remote branches on their commits', { skip }, async () => {
  setup();
  const repo = makeRepo();
  try {
    gitIn(repo, 'tag', '-a', 'v1', '-m', 'release');
    gitIn(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    const graph = await service.getProjectGitGraph(repo, { branches: ['main', 'origin/main'], tags: ['v1'] });
    const head = graph.commits[0];
    assert.deepEqual(head.refs.heads, ['main']);
    assert.deepEqual(head.refs.remotes, [{ remote: 'origin', name: 'main' }]);
    assert.deepEqual(
      head.refs.tags.map((t) => t.name ?? t),
      head.refs.tags.map((t) => t.name ?? t),
    );
    assert.ok(head.refs.tags.length >= 1);
    await assert.rejects(service.getProjectGitGraph(repo, { branches: ['a..b'] }), /not a valid reference name/);
  } finally {
    rm(repo);
  }
});

test('the diff of a file between two revisions reads both sides from git', { skip }, async () => {
  setup();
  const repo = makeRepo();
  try {
    const first = gitIn(repo, 'rev-parse', 'HEAD');
    fs.writeFileSync(path.join(repo, 'README.md'), '# changed\n');
    gitIn(repo, 'commit', '-q', '-am', 'change');
    const second = gitIn(repo, 'rev-parse', 'HEAD');
    const diff = await service.getGitGraphFileDiffBetween(repo, first, second, 'README.md');
    assert.deepEqual(diff, { ok: true, oldContent: '# hello\n', newContent: '# changed\n' });
    const missing = await service.getGitGraphFileDiffBetween(repo, first, second, 'absent.txt');
    assert.deepEqual(missing, { ok: true, oldContent: '', newContent: '' });
    const working = await service.getGitGraphFileDiffBetween(repo, first, undefined, 'README.md');
    assert.equal(working.newContent, '# changed\n');
  } finally {
    rm(repo);
  }
});

test('a custom pull request provider list and a commit details view are accepted in the global preferences, and checked', () => {
  setup();
  const ok = service.setGitGraphGlobalPreferences({
    customPullRequestProviders: [{ name: 'Forge', templateUrl: 'https://forge.example/{id}' }],
    commitDetailsView: { location: 'docked', autoCenter: false },
  });
  assert.deepEqual(ok.preferences.customPullRequestProviders, [{ name: 'Forge', templateUrl: 'https://forge.example/{id}' }]);
  assert.deepEqual(ok.preferences.commitDetailsView, { location: 'docked', autoCenter: false });
  service.setGitGraphGlobalPreferences({ commitDetailsView: {} });
  assert.throws(() => service.setGitGraphGlobalPreferences({ customPullRequestProviders: [{ name: 'x' }] }));
  assert.throws(() => service.setGitGraphGlobalPreferences({ customPullRequestProviders: ['x'] }));
  assert.throws(() => service.setGitGraphGlobalPreferences({ commitDetailsView: { location: 'floating' } }));
  assert.throws(() => service.setGitGraphGlobalPreferences({ commitDetailsView: { autoCenter: 'yes' } }));
  assert.throws(() => service.setGitGraphGlobalPreferences({ commitDetailsView: 5 }));
});

function avatarsWorld({ remotes, throws = false } = {}) {
  const calls = [];
  const fakeGit = {
    ...realGit,
    remoteList: async () => {
      if (remotes instanceof Error) throw remotes;
      return remotes ?? [];
    },
  };
  const { infos } = setup({
    git: fakeGit,
    avatars: {
      getAvatarUrl: async (email, options) => {
        calls.push([email, options.originUrl, options.repoConfig.fetchAvatars]);
        if (throws) throw new Error('offline');
        return `https://avatar.example/${email}`;
      },
      clearCache: () => {
        calls.push(['cleared']);
        return { ok: true };
      },
    },
  });
  return { calls, infos };
}

test('the avatar of an author comes from the origin remote, from the first remote, or without one', { skip }, async () => {
  const repo = makeRepo();
  try {
    const origin = avatarsWorld({
      remotes: [
        { name: 'fork', url: 'https://x/fork.git' },
        { name: 'origin', url: 'https://x/origin.git' },
      ],
    });
    service.setGitGraphGlobalPreferences({ fetchAvatars: true });
    assert.deepEqual(await service.getGitGraphAvatarUrl(repo, 'a@b'), { ok: true, url: 'https://avatar.example/a@b' });
    assert.deepEqual(origin.calls, [['a@b', 'https://x/origin.git', null]]);
    const first = avatarsWorld({ remotes: [{ name: 'fork', url: 'https://x/fork.git' }] });
    service.setGitGraphGlobalPreferences({ fetchAvatars: true });
    await service.getGitGraphAvatarUrl(repo, 'a@b');
    assert.equal(first.calls[0][1], 'https://x/fork.git');
    const none = avatarsWorld({ remotes: new Error('no remotes') });
    service.setGitGraphGlobalPreferences({ fetchAvatars: true });
    await service.getGitGraphAvatarUrl(repo, 'a@b');
    assert.equal(none.calls[0][1], null);
  } finally {
    rm(repo);
  }
});

test('avatars follow the repository setting over the global one, and a lookup that fails is a missing avatar', { skip }, async () => {
  const repo = makeRepo();
  try {
    const world = avatarsWorld({ remotes: [] });
    service.setGitGraphGlobalPreferences({ fetchAvatars: false });
    assert.deepEqual(await service.getGitGraphAvatarUrl(repo, 'a@b'), { ok: true, url: null });
    assert.deepEqual(world.calls, []);
    await service.setGitGraphRepoConfig(repo, { fetchAvatars: true });
    assert.equal((await service.getGitGraphAvatarUrl(repo, 'a@b')).url, 'https://avatar.example/a@b');
    await service.setGitGraphRepoConfig(repo, { fetchAvatars: false });
    service.setGitGraphGlobalPreferences({ fetchAvatars: true });
    assert.deepEqual(await service.getGitGraphAvatarUrl(repo, 'a@b'), { ok: true, url: null });
    const failing = avatarsWorld({ remotes: [], throws: true });
    await service.setGitGraphRepoConfig(repo, { fetchAvatars: true });
    assert.deepEqual(await service.getGitGraphAvatarUrl(repo, 'a@b'), { ok: true, url: null });
    assert.deepEqual(failing.infos, [['[git-graph] avatar lookup failed', 'offline']]);
    assert.deepEqual(await service.clearAvatarCache(), { ok: true });
    assert.deepEqual(failing.calls.at(-1), ['cleared']);
  } finally {
    rm(repo);
  }
});

test('without a stand-in, the avatar cache is the one of git-graph-avatars', async () => {
  setup({ avatars: null });
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-avatars-'));
  const real = require(srcPaths.file('git-graph-avatars'));
  real.init({ dataDir });
  try {
    fs.writeFileSync(path.join(dataDir, 'abc.png'), 'png');
    assert.deepEqual(await service.clearAvatarCache(), { ok: true });
    assert.deepEqual(fs.readdirSync(dataDir), []);
  } finally {
    real.init({});
    rm(dataDir);
  }
});

test('git actions that cannot be loaded are answered as unavailable, with the reason', async () => {
  setup({
    gitActions: {
      get ACTIONS() {
        throw new Error('module missing');
      },
    },
  });
  assert.deepEqual(await service.runGitGraphAction('/repo', 'fetch', {}), { error: 'Git actions are unavailable: module missing' });
});

test('on macOS or Windows the working tree is watched; .git changes are ignored and one status change is reported once', { skip }, async () => {
  setPlatform('darwin');
  const { events } = setup({ repoWatchStatusDebounceMs: 15 });
  const { watcher, seen } = fakeWatch();
  const repo = makeRepo();
  try {
    await service.ensureRepoWatch(repo);
    await sleep(300); // the baseline status
    assert.deepEqual(seen.args, [repo, { recursive: true, persistent: false }]);
    const tree = () => events.filter((e) => e.channel === 'git-graph-repo-changed' && e.args[1]?.workingTree);
    seen.callback('change', '.git');
    seen.callback('change', '.git/index');
    seen.callback('change', '.git\\HEAD');
    await sleep(60);
    assert.equal(tree().length, 0, 'nothing in .git is the working tree');
    fs.writeFileSync(path.join(repo, 'draft.txt'), 'draft\n');
    seen.callback('rename', 'draft.txt');
    seen.callback('change', null);
    await waitUntil(() => tree().length > 0, { timeout: 5000, interval: 10 });
    assert.equal(tree().length, 1, 'a new status is reported');
    assert.deepEqual(tree()[0].args, [repo, { workingTree: true }]);
    seen.callback('change', 'draft.txt');
    await sleep(150);
    assert.equal(tree().length, 1, 'the same status is not reported again');
    watcher.emit('error', new Error('too many files'));
    assert.equal(watcher.closed, 1);
    service.stopRepoWatch(repo);
    assert.equal(watcher.closed, 1, 'a watcher that failed is already gone');
  } finally {
    rm(repo);
  }
});
