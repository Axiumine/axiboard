// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-graph-service.ts over a git that is played by the test: options of the graph, rows that lack their fields, git
// answers that fail, diffs with every kind of change, a config file that is not usable, tags of every kind, and the
// ways a git action can end.
const srcPaths = require('../testing/paths');
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const service = require(srcPaths.file('git-graph-service'));

const dirs = [];
afterEach(() => {
  service.stopAllRepoWatches();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
const tmp = () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ggs-branches-')));
  dirs.push(dir);
  return dir;
};

function makeDb() {
  const rows = new Map();
  return {
    getSetting: (key) => (rows.has(key) ? JSON.parse(JSON.stringify(rows.get(key))) : null),
    setSetting: (key, value) => {
      rows.set(key, JSON.parse(JSON.stringify(value)));
    },
  };
}

const commit = (hash, parents = []) => ({ hash, shortHash: hash.slice(0, 7), parents, authorName: 'A', authorEmail: 'a@x', authorDate: 'd', committerName: 'C', committerEmail: 'c@x', commitDate: 'd', subject: hash });

/** A git whose answers are what `over` says; every call to run is noted in `calls`. */
function fakeGit(over = {}) {
  const calls = [];
  return {
    calls,
    run: async (args) => {
      calls.push(args);
      return over.run ? over.run(args) : '';
    },
    parsePorcelain: () => [],
    logWithParents: async (dir, options) => {
      calls.push(['log', options]);
      return over.log ?? [];
    },
    forEachRef: async () => over.refs ?? { heads: [], remotes: [], tags: [] },
    stashList: async () => {
      if (over.stashes instanceof Error) throw over.stashes;
      return over.stashes ?? [];
    },
    blobAtRevision: async () => 'blob',
    rootCommitHashes: async () => {
      if (over.roots instanceof Error) throw over.roots;
      return over.roots ?? ['r1'];
    },
    userDetails: async () => ({}),
    remoteList: async () => [],
    gitCommonDir: async () => '/nowhere',
    ...over.methods,
  };
}

function setup(over = {}, ctx = {}) {
  const git = fakeGit(over);
  const infos = [];
  service.init({ db: makeDb(), log: { info: (...a) => infos.push(a), error() {} }, git, ...ctx });
  return { git, infos };
}

test('a service that was not given a database says so, and one given nothing else uses the console and the real git', () => {
  service.init({});
  assert.throws(() => service.getGitGraphGlobalPreferences(), /not initialised with a db/);
  service.init({ db: makeDb() });
  assert.equal(service.getGitGraphGlobalPreferences().ok, true);
});

test('the pseudo-commits of a stash with no base commit or branch, and of an uncommitted change with no changes list', () => {
  const stash = service.synthesizeStashPseudoCommit({ hash: 'h', index: 3, message: 'm', date: '2026-01-01T00:00:00Z' });
  assert.deepEqual(stash.parents, []);
  assert.equal(stash.authorName, 'stash@{3}');
  const withBranch = service.synthesizeStashPseudoCommit({ hash: 'h', index: 0, branch: 'main', message: 'm', date: 'd', baseCommitHash: 'b' });
  assert.equal(withBranch.authorName, 'stash@{0} on main');
  const rows = service.interleavePseudoCommits([commit('c1')], { stashes: [{ hash: 's', index: 0, message: 'm', date: 'd' }] });
  assert.deepEqual(
    rows.map((r) => r.hash),
    ['c1'],
    'a stash with no base commit stays out',
  );
});

test('the options of a graph choose its revisions and order; with nothing to show, git is not asked', async () => {
  const w = setup({ log: [commit('c1')], refs: { heads: [{ name: 'main', hash: 'c1' }], remotes: [], tags: [] } });
  await service.getProjectGitGraph('/r', { showRemote: true, order: 'topo', showTags: false, includeReflogCommits: true, firstParentOnly: true });
  const options = w.git.calls.find((c) => c[0] === 'log')[1];
  assert.equal(options.order, 'topo');
  assert.deepEqual(options.revspec, ['--branches', '--remotes', '--reflog', '--first-parent']);
  await service.getProjectGitGraph('/r', { order: 'author-date', branches: ['main'], tags: [] });
  assert.equal(w.git.calls.filter((c) => c[0] === 'log').at(-1)[1].order, 'author-date');
  await service.getProjectGitGraph('/r', { order: 'nonsense', branches: [], showTags: false });
  const none = await service.getProjectGitGraph('/r', { branches: [], tags: [], showTags: false });
  assert.deepEqual(none.commits, [], 'no revision to read');
  assert.equal(w.git.calls.filter((c) => c[0] === 'log').length, 2);
});

test('refs that lack a list, or point at no loaded commit, change nothing; git that fails for stashes or the working tree is logged', async () => {
  const w = setup({
    log: [commit('c1')],
    refs: { heads: [{ name: 'main', hash: 'elsewhere' }], remotes: [{ remote: 'o', name: 'x', hash: 'elsewhere' }], tags: [{ name: 't', hash: 'elsewhere' }] },
    stashes: new Error('no stash'),
    run: async (args) => (args.includes('rev-parse') ? 'c1' : ''),
    methods: {
      parsePorcelain: () => {
        throw new Error('bad status');
      },
    },
  });
  const graph = await service.getProjectGitGraph('/r', {});
  assert.equal(graph.commits[0].refs, undefined);
  assert.equal(graph.commits[0].isHead, true);
  assert.deepEqual(
    w.infos.map((i) => i[0]),
    ['[git-graph] stashList failed', '[git-graph] uncommitted diff failed'],
  );
  const bare = setup({ log: [commit('c1')], refs: {} });
  const empty = await service.getProjectGitGraph('/r', {});
  assert.equal(empty.commits.length, 1);
  assert.ok(bare.git);
});

test('the uncommitted row counts the lines of an untracked file, and leaves a binary, an empty, a missing or a large one at 0', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'text.txt'), 'a\nb\nc');
  fs.writeFileSync(path.join(dir, 'newline.txt'), 'a\nb\n');
  fs.writeFileSync(path.join(dir, 'bin.dat'), Buffer.from([1, 0, 2]));
  fs.writeFileSync(path.join(dir, 'empty.txt'), '');
  fs.writeFileSync(path.join(dir, 'huge.txt'), Buffer.alloc(2 * 1024 * 1024 + 1, 97));
  fs.mkdirSync(path.join(dir, 'a-folder'));
  const names = ['text.txt', 'newline.txt', 'bin.dat', 'empty.txt', 'huge.txt', 'a-folder', 'missing.txt'];
  const changes = names.map((name) => ({ path: name, oldPath: null, status: 'untracked', staged: false }));
  setup({ methods: { parsePorcelain: () => changes }, run: async () => '' });
  const graph = await service.getProjectGitGraph(dir, { branches: [], tags: [], showTags: false });
  assert.deepEqual(
    graph.uncommitted.changes.map((c) => c.insertions),
    [3, 2, 0, 0, 0, 0, 0],
  );
});

test('the numstat of a change names renames, binary counts and rows with no path', async () => {
  const dir = tmp();
  const numstat = ['3\t1\tsrc/{old => new}.ts', '-\t-\tassets/logo.png', '2\t0\ta => b.txt', 'x\ty\t', '', '5\tz\tplain.txt'].join('\n');
  const changes = ['new.ts', 'assets/logo.png', 'b.txt', 'plain.txt'].map((name) => ({ path: name, oldPath: null, status: 'modified', staged: true }));
  setup({ methods: { parsePorcelain: () => changes }, run: async (args) => (args.includes('--numstat') ? numstat : '') });
  const graph = await service.getProjectGitGraph(dir, { branches: [], tags: [], showTags: false });
  assert.deepEqual(
    graph.uncommitted.changes.map((c) => [c.path, c.insertions, c.deletions]),
    [
      ['new.ts', 3, 1],
      ['assets/logo.png', 0, 0],
      ['b.txt', 2, 0],
      ['plain.txt', 5, 0],
    ],
  );
  assert.equal(graph.uncommitted.stagedCount, 4);
});

test('a git without runRaw reads the status with run, and the stash count and counts of a conflict are kept apart', async () => {
  const dir = tmp();
  const seen = [];
  setup({
    methods: {
      run: async (args) => {
        seen.push(args[0]);
        return '';
      },
      parsePorcelain: () => [
        { path: 'a', oldPath: null, status: 'conflicted', staged: true },
        { path: 'b', oldPath: null, status: 'modified', staged: false },
      ],
    },
  });
  const graph = await service.getProjectGitGraph(dir, { branches: [], tags: [], showTags: false });
  assert.equal(graph.uncommitted.stagedCount, 0);
  assert.ok(seen.length > 0);
  setup({ methods: { runRaw: async () => 'raw', parsePorcelain: (raw) => (raw === 'raw' ? [{ path: 'c', oldPath: null, status: 'modified', staged: true }] : []) } });
  assert.equal((await service.getProjectGitGraph(dir, { branches: [], tags: [], showTags: false })).uncommitted.stagedCount, 1);
});

test('a commit detail and a comparison list added, deleted, renamed, copied, unmerged and binary files', async () => {
  const nameStatus = ['A', 'added.txt', 'D', 'gone.txt', 'R100', 'old.txt', 'renamed.txt', 'C90', 'src.txt', 'copy.txt', 'U', 'conflict.txt', 'M', 'changed.txt', 'T', 'typechange.txt', 'X'].join('\0') + '\0';
  const numstat = ['1\t0\tadded.txt', '0\t4\tgone.txt', '2\t2\t', 'old.txt', 'renamed.txt', '-\t-\tchanged.txt', '9\t9\tunknown.txt', ''].join('\0');
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'fresh.txt'), 'one\ntwo\n');
  setup({
    run: async (args) => {
      if (args.includes('--name-status')) return nameStatus;
      if (args.includes('--numstat')) return numstat;
      if (args.includes('ls-files')) return 'fresh.txt\0added.txt\0';
      if (args.includes('log')) return ['a'.repeat(40), 'aaaaaaa', '', 'An', 'a@x', 'd', 'Cn', 'c@x', 'd', 'subject', 'the body'].join('\0');
      return '';
    },
  });
  const detail = await service.getGitGraphCommitDetail(dir, 'a'.repeat(40));
  assert.deepEqual(detail.commit.parents, []);
  assert.equal(detail.commit.body, 'the body');
  const byPath = Object.fromEntries(detail.files.map((f) => [f.path, f]));
  assert.equal(byPath['added.txt'].status, 'added');
  assert.equal(byPath['gone.txt'].status, 'deleted');
  assert.deepEqual([byPath['renamed.txt'].status, byPath['renamed.txt'].oldPath, byPath['renamed.txt'].insertions], ['renamed', 'old.txt', 2]);
  assert.deepEqual([byPath['copy.txt'].status, byPath['copy.txt'].oldPath], ['renamed', 'src.txt']);
  assert.equal(byPath['conflict.txt'].status, 'conflicted');
  assert.equal(byPath['changed.txt'].status, 'modified');
  assert.equal(byPath['typechange.txt'], undefined, 'a type change is not a kind of change it lists');
  assert.equal(byPath['unknown.txt'], undefined);
  const compare = await service.getGitGraphCompareDetail(dir, 'b'.repeat(40));
  assert.equal(compare.files.find((f) => f.path === 'fresh.txt').status, 'untracked');
  assert.equal(compare.files.find((f) => f.path === 'fresh.txt').insertions, 2);
  const between = await service.getGitGraphCompareDetail(dir, 'b'.repeat(40), 'c'.repeat(40));
  assert.equal(
    between.files.some((f) => f.status === 'untracked'),
    false,
  );
  await assert.rejects(service.getGitGraphCompareDetail(dir, 'b'.repeat(40), 'nothex'), /not a valid commit hash/);
});

test('the file of a revision needs a path inside the repository, and a diff to the working tree of a file that is gone is empty', async () => {
  const dir = tmp();
  setup();
  await assert.rejects(service.getGitGraphFileAtRevision(dir, 'main', ''), /path is required/);
  await assert.rejects(service.getGitGraphFileAtRevision(dir, 'main', undefined), /path is required/);
  await assert.rejects(service.getGitGraphFileAtRevision(dir, 'main', '../outside'), /outside the repository/);
  const diff = await service.getGitGraphFileDiffBetween(dir, 'main', null, 'gone.txt');
  assert.deepEqual(diff, { ok: true, oldContent: 'blob', newContent: '' });
});

test('a config file in the repository that is too big, not an object, or not JSON is not used', async () => {
  const dir = tmp();
  setup();
  const file = path.join(dir, '.axiboard-git-graph.json');
  fs.writeFileSync(file, 'x'.repeat(300 * 1024));
  assert.equal((await service.exportGitGraphRepoConfig(dir)).ok, true);
  for (const text of ['null', '5', '{ broken']) {
    fs.writeFileSync(file, text);
    const config = await service.getGitGraphRepoConfig(dir);
    assert.equal(config.ok, true);
    assert.equal(config.external?.present ?? false, false);
  }
  fs.rmSync(file);
  fs.mkdirSync(file);
  assert.equal((await service.getGitGraphRepoConfig(dir)).ok, true);
});

test('a repository whose root commits cannot be read gets the default config and none is stored, and a patch that is null changes nothing', async () => {
  setup({ roots: new Error('no commits') });
  const config = await service.getGitGraphRepoConfig('/some/repo');
  assert.deepEqual(config.config.rootCommitHashes, []);
  assert.equal((await service.setGitGraphRepoConfig('/some/repo', null)).ok, true);
  assert.equal((await service.setGitGraphRepoConfig('/some/repo', undefined)).ok, true);
  assert.throws(() => service.setGitGraphGlobalPreferences({ dialogDefaults: 'x' }), /dialogDefaults/);
});

test('a tag that is not there is an error, a lightweight tag has its commit, an annotated one its tagger', async () => {
  setup({ run: async () => '' });
  await assert.rejects(service.getGitGraphTagDetails('/r', 'ghost'), /Tag not found: ghost/);
  setup({ run: async () => ['o'.repeat(40), '', '', '', '', ''].join('\0') });
  const light = await service.getGitGraphTagDetails('/r', 'v1');
  assert.deepEqual([light.tag.commitHash, light.tag.tagger, light.tag.email, light.tag.date, light.tag.message], ['o'.repeat(40), null, null, null, '']);
  setup({ run: async () => ['o'.repeat(40), 'c'.repeat(40), 'Tagger', 'tagger@x', '2026-01-01', 'Release'].join('\0') });
  const annotated = await service.getGitGraphTagDetails('/r', 'v2');
  assert.deepEqual([annotated.tag.tagger, annotated.tag.email, annotated.tag.commitHash, annotated.tag.message], ['Tagger', 'tagger@x', 'c'.repeat(40), 'Release']);
});

test('an action that returns nothing, a value that is not an object, or an error with no message still ends as an answer', async () => {
  const sent = [];
  const actions = {
    ACTIONS: {
      nothing: { run: async () => undefined },
      scalar: { run: async () => 5 },
      object: {
        run: async (d, params, opts) => {
          opts.onProgress('half way');
          return { extra: params.x };
        },
      },
      broken: {
        run: async () => {
          throw Object.assign(new Error(''), { message: '' });
        },
      },
      plain: {
        run: async () => {
          throw 'plain text';
        },
      },
      fetchRemote: { run: async (d, p, opts) => new Promise((resolve, reject) => opts.signal.addEventListener('abort', () => reject(new Error('aborted')))) },
      commitStaged: { run: async (d, p, opts) => new Promise((resolve, reject) => opts.signal.addEventListener('abort', () => reject(new Error('aborted')))) },
    },
  };
  setup({}, { gitActions: actions, send: (...args) => sent.push(args), actionTimeoutMs: 30, networkActionTimeoutMs: 40, commitActionTimeoutMs: 50 });
  assert.deepEqual(await service.runGitGraphAction('/r', 'nothing'), { ok: true });
  assert.deepEqual(await service.runGitGraphAction('/r', 'scalar', {}), { ok: true });
  assert.deepEqual(await service.runGitGraphAction('/r', 'object', { x: 1 }), { ok: true, extra: 1 });
  assert.deepEqual(
    sent.map((s) => s[0]),
    ['git-graph-action-progress'],
  );
  assert.equal((await service.runGitGraphAction('/r', 'broken', {})).error, 'Error');
  assert.equal((await service.runGitGraphAction('/r', 'plain', {})).error, 'plain text');
  assert.equal((await service.runGitGraphAction('/r', 'fetchRemote', {})).error, 'git-graph: "fetchRemote" timed out');
  assert.equal((await service.runGitGraphAction('/r', 'commitStaged', {})).error, 'git-graph: "commitStaged" timed out');
});

const changed = (name, status = 'modified') => ({ path: name, oldPath: null, status, staged: false });

test('a file with lines deleted and none added is counted so, and a numstat that git cannot make leaves the counts at 0', async () => {
  const dir = tmp();
  setup({ methods: { parsePorcelain: () => [changed('only-deleted.txt')] }, run: async (args) => (args.includes('--numstat') ? '0\t4\tonly-deleted.txt' : '') });
  const counted = await service.getProjectGitGraph(dir, { branches: [], tags: [], showTags: false });
  assert.deepEqual(
    counted.uncommitted.changes.map((c) => [c.insertions, c.deletions]),
    [[0, 4]],
  );
  const noHead = async (args) => {
    if (args.includes('--numstat')) throw new Error('no HEAD yet');
    return '';
  };
  setup({ methods: { parsePorcelain: () => [changed('new.txt')] }, run: noHead });
  const unborn = await service.getProjectGitGraph(dir, { branches: [], tags: [], showTags: false });
  assert.deepEqual(
    unborn.uncommitted.changes.map((c) => [c.path, c.insertions, c.deletions]),
    [['new.txt', 0, 0]],
  );
});

test('a git that knows no refs marks no head, and several refs on one commit are all listed on it', async () => {
  setup({ log: [commit('c1')], run: async (args) => (args.includes('rev-parse') ? 'c1' : ''), methods: { forEachRef: async () => null } });
  const none = await service.getProjectGitGraph('/r', {});
  assert.equal(none.commits[0].isHead, undefined);
  const refs = {
    heads: [
      { name: 'main', hash: 'c1' },
      { name: 'dev', hash: 'c1' },
    ],
    remotes: [
      { remote: 'o', name: 'main', hash: 'c1' },
      { remote: 'o', name: 'dev', hash: 'c1' },
    ],
    tags: [
      { name: 'v1', hash: 'c1' },
      { name: 'v2', hash: 'c1' },
    ],
  };
  refs.remotes.push({ remote: 'o', name: 'side', hash: 'c2' });
  refs.tags.push({ name: 'v3', hash: 'c3' });
  setup({ log: [commit('c1'), commit('c2'), commit('c3')], refs });
  const graph = await service.getProjectGitGraph('/r', {});
  assert.deepEqual(graph.commits[0].refs, {
    heads: ['main', 'dev'],
    remotes: [
      { remote: 'o', name: 'main' },
      { remote: 'o', name: 'dev' },
    ],
    tags: ['v1', 'v2'],
  });
  assert.deepEqual(graph.commits[1].refs, { heads: [], remotes: [{ remote: 'o', name: 'side' }], tags: [] });
  assert.deepEqual(graph.commits[2].refs, { heads: [], remotes: [], tags: ['v3'] });
});

test("a numstat record whose path is the next field is read as that file's counts", async () => {
  const dir = tmp();
  setup({
    run: async (args) => {
      if (args.includes('--name-status')) return 'M\0kept.txt\0';
      if (args.includes('--numstat')) return '5\t2\0kept.txt\0';
      return '';
    },
  });
  const compare = await service.getGitGraphCompareDetail(dir, 'b'.repeat(40), 'c'.repeat(40));
  assert.deepEqual(
    compare.files.map((f) => [f.path, f.insertions, f.deletions]),
    [['kept.txt', 5, 2]],
  );
});

test('a trusted config file that is too big, a folder, not an object or not JSON leaves the stored settings in force', async () => {
  const dir = tmp();
  setup();
  const file = path.join(dir, '.axiboard-git-graph.json');
  fs.writeFileSync(file, JSON.stringify({ customDisplayName: 'Shared name' }));
  assert.equal((await service.trustGitGraphRepoConfig(dir, true)).config.customDisplayName, 'Shared name');
  const unused = async () => {
    const answer = await service.getGitGraphRepoConfig(dir);
    assert.deepEqual([answer.trusted, answer.config.customDisplayName], [true, service.DEFAULT_REPO_CONFIG.customDisplayName]);
  };
  for (const text of ['x'.repeat(65 * 1024), 'null', '5', '{ broken']) {
    fs.writeFileSync(file, text);
    await unused();
  }
  fs.rmSync(file);
  fs.mkdirSync(file);
  await unused();
});

test('a stored config with no list of root commits, in a repository that has none to tell, is the config of that repository', async () => {
  service.init({ db: { getSetting: () => ({ customDisplayName: 'Mine' }), setSetting() {} }, log: { info() {}, error() {} }, git: fakeGit({ methods: { rootCommitHashes: async () => null } }) });
  const answer = await service.getGitGraphRepoConfig('/r');
  assert.deepEqual([answer.ok, answer.config.customDisplayName], [true, 'Mine']);
});

test('a progress line that cannot be sent does not stop the action', async () => {
  const actions = {
    ACTIONS: {
      slow: {
        run: async (d, params, opts) => {
          opts.onProgress('half way');
          return { done: true };
        },
      },
    },
  };
  let tried = 0;
  setup(
    {},
    {
      gitActions: actions,
      send: () => {
        tried += 1;
        throw new Error('window is gone');
      },
    },
  );
  assert.deepEqual(await service.runGitGraphAction('/r', 'slow', {}), { ok: true, done: true });
  assert.equal(tried, 1);
});

test('an action that fails is told by its message, or by what it threw when it has none', async () => {
  const actions = {
    ACTIONS: {
      loud: {
        run: async () => {
          throw new Error('rejected');
        },
      },
      quiet: {
        run: async () => {
          throw new Error('');
        },
      },
      words: {
        run: async () => {
          throw 'plain words';
        },
      },
    },
  };
  setup({}, { gitActions: actions, send: () => {} });
  assert.deepEqual(await service.runGitGraphAction('/r', 'loud', {}), { error: 'rejected' });
  assert.deepEqual(await service.runGitGraphAction('/r', 'quiet', {}), { error: 'Error' });
  assert.deepEqual(await service.runGitGraphAction('/r', 'words', {}), { error: 'plain words' });
});
