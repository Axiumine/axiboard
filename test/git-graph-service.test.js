// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { haveGit, gitIn, makeRepo, rm, setupService } = require('./helpers/git-graph-service-rig');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const service = require(srcPaths.file('git-graph-service'));

// --- Pseudo-commit synthesis — pure, no git needed ---

test('synthesizeStashPseudoCommit/synthesizeUncommittedPseudoCommit produce commit-shaped rows', () => {
  const stashPseudo = service.synthesizeStashPseudoCommit({ hash: 'deadbeef', index: 0, branch: 'main', message: 'WIP on main: x', date: '2024-01-01T00:00:00Z', baseCommitHash: 'cafef00d' });
  assert.equal(stashPseudo.kind, 'stash');
  assert.deepEqual(stashPseudo.parents, ['cafef00d']);
  assert.equal(stashPseudo.hash, 'deadbeef');

  const uncommittedPseudo = service.synthesizeUncommittedPseudoCommit('cafef00d', { changeCount: 3, changes: [] });
  assert.equal(uncommittedPseudo.kind, 'uncommitted');
  assert.deepEqual(uncommittedPseudo.parents, ['cafef00d']);
  assert.match(uncommittedPseudo.subject, /Uncommitted Changes \(3\)/);

  const noParentUncommitted = service.synthesizeUncommittedPseudoCommit(null, null);
  assert.deepEqual(noParentUncommitted.parents, []);
  assert.match(noParentUncommitted.subject, /\(0\)/);
});

test('interleavePseudoCommits inserts a stash above its base commit and uncommitted on top', () => {
  const commits = [
    { hash: 'c3', parents: ['c2'] },
    { hash: 'c2', parents: ['c1'] },
    { hash: 'c1', parents: [] },
  ];
  const stashes = [{ hash: 'stash1', index: 0, branch: 'main', message: 'WIP', date: 'now', baseCommitHash: 'c2' }];
  const uncommitted = { changeCount: 1, changes: [] };
  const merged = service.interleavePseudoCommits(commits, { stashes, uncommitted, headHash: 'c3' });
  assert.deepEqual(
    merged.map((c) => c.hash),
    ['#uncommitted', 'c3', 'stash1', 'c2', 'c1'],
  );
});

test('interleavePseudoCommits leaves out a stash whose base commit is outside the loaded window', () => {
  const commits = [{ hash: 'c3', parents: ['c2'] }];
  const stashes = [{ hash: 'stash1', index: 0, branch: 'main', message: 'WIP', date: 'now', baseCommitHash: 'not-loaded' }];
  const merged = service.interleavePseudoCommits(commits, { stashes, uncommitted: null, headHash: 'c3' });
  assert.deepEqual(
    merged.map((c) => c.hash),
    ['c3'],
  );
});

// --- Global preferences ---

test('getGitGraphGlobalPreferences returns the documented defaults', () => {
  setupService();
  const { preferences } = service.getGitGraphGlobalPreferences();
  assert.equal(preferences.initialLoad, 300);
  assert.equal(preferences.loadMore, 100);
  assert.equal(preferences.commitsOrder, undefined); // commitsOrder is a RepoConfig field, not GlobalPrefs
  assert.equal(preferences.dateFormat, 'date-time');
  assert.equal(preferences.repositoryDropdownOrder, 'attachmentOrder');
  assert.equal(preferences.dialogDefaults.merge.noFastForward, true);
  assert.equal(preferences.dialogDefaults.pushBranch.setUpstream, true);
  assert.equal(preferences.graphColours.length, 12);
});

test('setGitGraphGlobalPreferences merges top-level and one level into dialogDefaults', () => {
  setupService();
  service.setGitGraphGlobalPreferences({ initialLoad: 50, dialogDefaults: { merge: { noFastForward: false } } });
  const { preferences } = service.getGitGraphGlobalPreferences();
  assert.equal(preferences.initialLoad, 50);
  assert.equal(preferences.loadMore, 100); // untouched sibling survives the merge
  assert.equal(preferences.dialogDefaults.merge.noFastForward, false);
  assert.equal(preferences.dialogDefaults.merge.squashCommits, false); // untouched sibling field survives
  assert.equal(preferences.dialogDefaults.pushBranch.setUpstream, true); // untouched sibling dialog survives
});

// --- Repo config + identity cache ---

test('getGitGraphRepoConfig defaults on first read and persists rootCommitHashes', { skip: !haveGit && 'git not installed' }, async () => {
  setupService();
  const repo = makeRepo();
  try {
    const { config, trusted } = await service.getGitGraphRepoConfig(repo);
    assert.equal(trusted, false);
    assert.equal(config.showStashes, true);
    assert.equal(config.commitsOrder, 'date');
    assert.equal(config.rootCommitHashes.length, 1);
  } finally {
    rm(repo);
  }
});

test('a stale RepoConfig is ignored (not inherited) when a different repo now occupies the path', { skip: !haveGit && 'git not installed' }, async () => {
  setupService();
  const repoA = makeRepo();
  try {
    await service.setGitGraphRepoConfig(repoA, { customDisplayName: 'Repo A', showTags: false });
    let { config } = await service.getGitGraphRepoConfig(repoA);
    assert.equal(config.customDisplayName, 'Repo A');

    // Simulate a worktree-reuse: a different repository now lives at
    // the same path, but the stored RepoConfig (keyed by path) still says
    // "Repo A" — force an actual identity change by rewriting history.
    fs.rmSync(path.join(repoA, '.git'), { recursive: true, force: true });
    gitIn(repoA, 'init', '-q', '-b', 'main');
    gitIn(repoA, 'config', 'user.email', 'test@example.com');
    gitIn(repoA, 'config', 'user.name', 'Test');
    fs.writeFileSync(path.join(repoA, 'other.txt'), 'x\n');
    gitIn(repoA, 'add', 'other.txt');
    gitIn(repoA, 'commit', '-q', '-m', 'a different repo entirely');

    ({ config } = await service.getGitGraphRepoConfig(repoA));
    assert.equal(config.customDisplayName, null, 'stale config must not be inherited by the new repo at this path');
    assert.equal(config.showTags, true, "defaults, not the old repo's override");
  } finally {
    rm(repoA);
  }
});

test('setGitGraphRepoConfig cannot be used to smuggle in rootCommitHashes/trustedExternalConfig directly', { skip: !haveGit && 'git not installed' }, async () => {
  setupService();
  const repo = makeRepo();
  try {
    await service.setGitGraphRepoConfig(repo, { rootCommitHashes: ['forged'], trustedExternalConfig: true, showTags: false });
    const { config, trusted } = await service.getGitGraphRepoConfig(repo);
    assert.equal(trusted, false);
    assert.notDeepEqual(config.rootCommitHashes, ['forged']);
    assert.equal(config.showTags, false);
  } finally {
    rm(repo);
  }
});

test('setGitGraphRepoConfig silently strips avatarsSelfHostedGitLabHost — only setGitGraphAvatarsSelfHostedGitLabHost can set it', { skip: !haveGit && 'git not installed' }, async () => {
  setupService();
  const repo = makeRepo();
  try {
    await service.setGitGraphRepoConfig(repo, { avatarsSelfHostedGitLabHost: 'attacker.example', showTags: false });
    let { config } = await service.getGitGraphRepoConfig(repo);
    assert.equal(config.avatarsSelfHostedGitLabHost, null, 'the generic patch channel must never set this field');
    assert.equal(config.showTags, false, 'the rest of the patch still applies');

    ({ config } = await service.setGitGraphAvatarsSelfHostedGitLabHost(repo, 'git.internal.example'));
    assert.equal(config.avatarsSelfHostedGitLabHost, 'git.internal.example');

    await assert.rejects(service.setGitGraphAvatarsSelfHostedGitLabHost(repo, 'not a host!'), /not a valid host name/);
  } finally {
    rm(repo);
  }
});

test('a repo-committed external config file is never applied until explicitly trusted', { skip: !haveGit && 'git not installed' }, async () => {
  setupService();
  const repo = makeRepo();
  try {
    fs.writeFileSync(
      path.join(repo, '.axiboard-git-graph.json'),
      JSON.stringify({
        issueLinking: { regex: '#(\\d+)', url: 'https://example.com/$1', useGlobally: false },
        customDisplayName: 'From repo file',
      }),
    );

    let { config, trusted } = await service.getGitGraphRepoConfig(repo);
    assert.equal(trusted, false);
    assert.equal(config.issueLinking, null, 'untrusted external config must not be applied');
    assert.equal(config.customDisplayName, null);

    await service.trustGitGraphRepoConfig(repo, true);
    ({ config, trusted } = await service.getGitGraphRepoConfig(repo));
    assert.equal(trusted, true);
    assert.equal(config.customDisplayName, 'From repo file');
    assert.equal(config.issueLinking.regex, '#(\\d+)');

    await service.trustGitGraphRepoConfig(repo, false);
    ({ config, trusted } = await service.getGitGraphRepoConfig(repo));
    assert.equal(trusted, false);
    assert.equal(config.customDisplayName, null, 'revoking trust falls back to defaults/user-set fields again');
  } finally {
    rm(repo);
  }
});

test("trust is pinned to the file's reviewed content: a later, unreviewed edit reverts the repo to untrusted", { skip: !haveGit && 'git not installed' }, async () => {
  setupService();
  const repo = makeRepo();
  const configFile = path.join(repo, '.axiboard-git-graph.json');
  try {
    fs.writeFileSync(configFile, JSON.stringify({ customDisplayName: 'Reviewed name' }));
    await service.trustGitGraphRepoConfig(repo, true);
    let { config, trusted } = await service.getGitGraphRepoConfig(repo);
    assert.equal(trusted, true);
    assert.equal(config.customDisplayName, 'Reviewed name');

    // Simulate a further, unreviewed commit changing the trusted file.
    fs.writeFileSync(configFile, JSON.stringify({ customDisplayName: 'Sneaked in later' }));
    ({ config, trusted } = await service.getGitGraphRepoConfig(repo));
    assert.equal(trusted, false, 'content changed since review — trust does not carry over');
    assert.equal(config.customDisplayName, null, 'the new, unreviewed content must never be applied');

    // The repo is left untrusted in storage too, not just in this one reply.
    ({ trusted } = await service.getGitGraphRepoConfig(repo));
    assert.equal(trusted, false);
  } finally {
    rm(repo);
  }
});

// --- setGitGraphRepoConfig/setGitGraphGlobalPreferences validate every field ---

test('setGitGraphRepoConfig rejects an unknown field before writing anything', { skip: !haveGit && 'git not installed' }, async () => {
  const { db } = setupService();
  const repo = makeRepo();
  try {
    await assert.rejects(service.setGitGraphRepoConfig(repo, { notARealField: true }), /Unknown Git Graph repository setting.*notARealField/);
    assert.equal(db.rows.has(`gitGraph.repo:${repo}`), false, 'a rejected patch must not touch storage at all');
  } finally {
    rm(repo);
  }
});

test('setGitGraphRepoConfig rejects a wrong-typed value for a real field', { skip: !haveGit && 'git not installed' }, async () => {
  setupService();
  const repo = makeRepo();
  try {
    await assert.rejects(service.setGitGraphRepoConfig(repo, { showTags: 'yes' }), /Invalid value.*showTags/);
    await assert.rejects(service.setGitGraphRepoConfig(repo, { commitsOrder: 'newest-first' }), /Invalid value.*commitsOrder/);
    await assert.rejects(service.setGitGraphRepoConfig(repo, { onLoadShowSpecificBranches: 'main' }), /Invalid value.*onLoadShowSpecificBranches/);
    const { config } = await service.getGitGraphRepoConfig(repo);
    assert.equal(config.showTags, true, 'the rejected patches never partially applied');
  } finally {
    rm(repo);
  }
});

test('setGitGraphRepoConfig accepts every documented field shape the view round-trips', { skip: !haveGit && 'git not installed' }, async () => {
  setupService();
  const repo = makeRepo();
  try {
    const patch = {
      showRemoteBranches: false,
      showStashes: false,
      muteMergeCommits: false,
      onlyFollowFirstParent: true,
      commitsOrder: 'topo',
      columnWidths: { date: 120, author: 80 },
      branchDropdownSelection: ['main', 'feature'],
      perRemoteVisibility: { origin: true, upstream: false },
      fetchAvatars: true,
      issueLinking: { regex: '#(\\d+)', url: 'https://example.com/$1', useGlobally: false },
      pullRequestProvider: { kind: 'github', sourceRemote: 'origin', destRemote: 'origin', destBranch: 'main' },
      codeReview: { abc123: { reviewedPaths: ['a.txt'], startedAt: '2024-01-01' } },
    };
    const { config } = await service.setGitGraphRepoConfig(repo, patch);
    assert.equal(config.showRemoteBranches, false);
    assert.equal(config.commitsOrder, 'topo');
    assert.deepEqual(config.columnWidths, { date: 120, author: 80 });
    assert.deepEqual(config.branchDropdownSelection, ['main', 'feature']);
    assert.deepEqual(config.perRemoteVisibility, { origin: true, upstream: false });
    assert.equal(config.issueLinking.regex, '#(\\d+)');
    assert.equal(config.pullRequestProvider.kind, 'github');
    assert.ok(config.codeReview.abc123);
  } finally {
    rm(repo);
  }
});

test('setGitGraphGlobalPreferences rejects an unknown top-level field', () => {
  setupService();
  assert.throws(() => service.setGitGraphGlobalPreferences({ notAField: 1 }), /Unknown Git Graph preference.*notAField/);
});

test('setGitGraphGlobalPreferences rejects a wrong-typed value for a real field', () => {
  setupService();
  assert.throws(() => service.setGitGraphGlobalPreferences({ initialLoad: 'lots' }), /Invalid value.*initialLoad/);
  assert.throws(() => service.setGitGraphGlobalPreferences({ dateFormat: 'yyyy-mm-dd' }), /Invalid value.*dateFormat/);
});

test('setGitGraphGlobalPreferences rejects an unknown dialogDefaults sub-key', () => {
  setupService();
  assert.throws(() => service.setGitGraphGlobalPreferences({ dialogDefaults: { notADialog: {} } }), /Unknown Git Graph dialog default.*notADialog/);
  // A known dialog with a nested patch still goes through (matches the
  // existing "merges top-level and one level into dialogDefaults" test).
  service.setGitGraphGlobalPreferences({ dialogDefaults: { pushBranch: { setUpstream: false } } });
  assert.equal(service.getGitGraphGlobalPreferences().preferences.dialogDefaults.pushBranch.setUpstream, false);
});

// --- exportGitGraphRepoConfig ---

test('exportGitGraphRepoConfig writes only the allow-listed fields, atomically, to the repo root', { skip: !haveGit && 'git not installed' }, async () => {
  setupService();
  const repo = makeRepo();
  try {
    await service.setGitGraphRepoConfig(repo, {
      issueLinking: { regex: '#(\\d+)', url: 'https://example.com/$1', useGlobally: false },
      customDisplayName: 'Shared config',
      showTags: false, // NOT in the export allow-list — must not appear in the written file
    });
    const { path: written } = await service.exportGitGraphRepoConfig(repo);
    assert.equal(written, path.join(repo, '.axiboard-git-graph.json'));
    const onDisk = JSON.parse(fs.readFileSync(written, 'utf8'));
    assert.deepEqual(Object.keys(onDisk).sort(), ['customDisplayName', 'issueLinking', 'pullRequestProvider']);
    assert.equal(onDisk.customDisplayName, 'Shared config');
    assert.equal(onDisk.issueLinking.regex, '#(\\d+)');
    assert.equal(onDisk.showTags, undefined, 'a non-allow-listed field must never be written');

    // No leftover temp file from the atomic write.
    const entries = fs.readdirSync(repo).filter((name) => name.includes('.axiboard-git-graph.json.') && name.endsWith('.tmp'));
    assert.deepEqual(entries, []);
  } finally {
    rm(repo);
  }
});

test('a repo exported then re-trusted round-trips through the same allow-list on the way back in', { skip: !haveGit && 'git not installed' }, async () => {
  setupService();
  const repoA = makeRepo('axiboard-gg-export-a-');
  const repoB = makeRepo('axiboard-gg-export-b-');
  try {
    await service.setGitGraphRepoConfig(repoA, { customDisplayName: 'Team config', issueLinking: { regex: '#(\\d+)', url: 'https://x/$1', useGlobally: false } });
    const { path: exported } = await service.exportGitGraphRepoConfig(repoA);
    fs.copyFileSync(exported, path.join(repoB, '.axiboard-git-graph.json'));

    let { config, trusted } = await service.getGitGraphRepoConfig(repoB);
    assert.equal(trusted, false, 'a freshly-copied file is not auto-trusted just because it exists');
    assert.equal(config.customDisplayName, null);

    await service.trustGitGraphRepoConfig(repoB, true);
    ({ config, trusted } = await service.getGitGraphRepoConfig(repoB));
    assert.equal(trusted, true);
    assert.equal(config.customDisplayName, 'Team config');
    assert.equal(config.issueLinking.regex, '#(\\d+)');
  } finally {
    rm(repoA);
    rm(repoB);
  }
});

// --- getGitGraphUserDetails ---

test('getGitGraphUserDetails delegates to git.userDetails for the repo', { skip: !haveGit && 'git not installed' }, async () => {
  setupService();
  const repo = makeRepo();
  try {
    const { ok, details } = await service.getGitGraphUserDetails(repo);
    assert.equal(ok, true);
    assert.deepEqual(details.local, { name: 'Test', email: 'test@example.com' });
  } finally {
    rm(repo);
  }
});
