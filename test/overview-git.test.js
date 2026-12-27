// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Overview's readers of Git (src/main/overview/readers/git.ts, worktrees.ts), on real repositories: what is not committed,
// the last commits, the commits of each day, the worktrees with their sessions, and the branches that are merged. All of it
// without a fetch, a lock or an object left in the repository.
const { after, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { commit, git, makeRepo, ownGitConfig, worktree } = require('../testing/merge-queue-repo');
const paths = require('../testing/paths');

const main = (name) => require(paths.file(`src/main/${name}`));
const { createRepos } = main('overview/repos');
const { commitOf, daysReader, filesMsOn, gitReader, graphReader } = main('overview/readers/git');
const { createCounter, gitDays } = main('overview/commit-days');
const { mergedReader, worktreesReader } = main('overview/readers/worktrees');
const { parseStatus, readGit, readCheckout, readWorktrees, withScratchObjects } = main('overview/git-read');
const { parseNumstat, readGitState, sideOf } = main('overview/git-state');
const { startTimeLimit } = main('overview/time-limit');

const made = [ownGitConfig()];
after(() => made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));
const repoOf = (files) => {
  const repo = makeRepo(files);
  made.push(repo.base);
  return repo;
};
const within = (work) => work();
const NOW = Date.UTC(2026, 11, 24, 12);

/** What a reader gives of a project's folders, and the folders it had watched. */
async function read(reader, root, { folders = [], last = null } = {}) {
  const watched = [];
  const tools = {
    now: () => NOW,
    last,
    maxAge: 0,
    soFar() {},
    sessionIds: () => new Set(),
    ask: async () => assert.fail('no handler is asked'),
    repos: (service) => createRepos({ now: () => NOW, chosenRemotes: () => [] })({ id: 'p1', root, folders }, service),
    watch: async (by, folder) => {
      watched.push([by, folder]);
    },
  };
  const { value } = await reader.read({ id: 'p1', root, folders }, tools);
  return { parts: value?.parts, value, watched };
}

const names = (files) => files.map(({ path: file }) => file);

test('the folder of a project: its branch, its changed files with their lines and the list each is in, the conflicts first', async () => {
  const repo = repoOf({ 'a.txt': 'one\ntwo\n', 'old name.txt': 'same\ncontent\nhere\n', 'gone.txt': 'x\n', 'both.txt': '1\n', 'image.bin': '\0\0', 'z.txt': 'base\n' });
  git(repo.root, 'checkout', '--quiet', '-b', 'other');
  commit(repo.root, { 'z.txt': 'theirs\n' });
  git(repo.root, 'checkout', '--quiet', 'main');
  commit(repo.root, { 'z.txt': 'ours\n' });
  assert.throws(() => git(repo.root, 'merge', '--quiet', 'other'));
  git(repo.root, 'mv', 'old name.txt', 'new name.txt');
  fs.writeFileSync(path.join(repo.root, 'both.txt'), '1\n2\n');
  git(repo.root, 'add', 'both.txt');
  fs.writeFileSync(path.join(repo.root, 'both.txt'), '1\n2\n3\n');
  fs.writeFileSync(path.join(repo.root, 'a.txt'), 'one\n');
  fs.writeFileSync(path.join(repo.root, 'image.bin'), '\0\0\0');
  fs.rmSync(path.join(repo.root, 'gone.txt'));
  fs.mkdirSync(path.join(repo.root, 'new'));
  fs.writeFileSync(path.join(repo.root, 'new', 'b.txt'), 'x\ny\n');
  const { parts, watched } = await read(gitReader, repo.root);
  assert.deepEqual([parts.length, parts[0].name, parts[0].total, watched], [1, 'repo', 1, [['git', repo.root]]]);
  const [state] = parts[0].items;
  assert.deepEqual([state.branch, state.upstream, state.fetchedAt, state.changed, state.conflicts, state.isLeast], ['main', { name: 'origin/main', ahead: 1, behind: 0 }, null, 7, 1, false]);
  assert.match(state.head, /^[0-9a-f]{40}$/);
  const seen = Object.fromEntries(state.files.map(({ path: file, side, kind, added, removed, oldPath }) => [file, [side, kind, added, removed, oldPath]]));
  assert.equal(state.files[0].path, 'z.txt');
  assert.deepEqual([seen['z.txt'][0], seen['z.txt'][1]], ['merge', 'conflicted']);
  assert.deepEqual(seen['a.txt'], ['unstaged', 'modified', 0, 1, null]);
  assert.deepEqual(seen['new name.txt'], ['staged', 'renamed', 0, 0, 'old name.txt']);
  assert.deepEqual(seen['both.txt'], ['unstaged', 'modified', 2, 0, null], 'one changed in both lists is where there is still something to do');
  assert.deepEqual(seen['image.bin'], ['unstaged', 'modified', null, null, null]);
  assert.deepEqual(seen['gone.txt'], ['unstaged', 'deleted', 0, 1, null]);
  assert.deepEqual(seen['new/b.txt'], ['unstaged', 'untracked', 2, 0, null]);
  assert.ok(state.added >= 4 && state.removed >= 2);
});

test('a folder with nothing changed, one before its first commit, and one with no branch', async () => {
  const repo = repoOf();
  fs.writeFileSync(path.join(repo.root, '.git', 'FETCH_HEAD'), '');
  fs.utimesSync(path.join(repo.root, '.git', 'FETCH_HEAD'), 5, 5);
  const side = worktree(repo, 'side');
  const own = path.join(repo.root, '.git', 'worktrees', 'side', 'FETCH_HEAD');
  fs.writeFileSync(own, '');
  fs.utimesSync(own, 9, 9);
  const [clean] = (await read(gitReader, repo.root)).parts[0].items;
  assert.deepEqual([clean.changed, clean.added, clean.removed, clean.files, clean.fetchedAt], [0, null, null, [], 9000], 'fetched last from a worktree');
  git(repo.root, 'checkout', '--quiet', '--detach');
  git(repo.root, 'branch', '--quiet', '-D', '-r', 'origin/main');
  const [detached] = (await read(gitReader, repo.root)).parts[0].items;
  assert.deepEqual([detached.branch, detached.upstream], [null, null]);
  git(side, 'branch', '--set-upstream-to=main');
  git(repo.root, 'branch', '--quiet', '-D', 'main');
  const { parts } = await read(gitReader, side);
  assert.deepEqual(parts[0].items[0].upstream, { name: 'main', ahead: null, behind: null }, 'an upstream that is gone');
  const empty = path.join(repo.base, 'empty');
  git(repo.base, 'init', '--quiet', empty);
  fs.writeFileSync(path.join(empty, 'staged.txt'), '1\n2\n');
  git(empty, 'add', 'staged.txt');
  const first = await read(gitReader, empty);
  assert.deepEqual([first.parts[0].items[0].head, first.parts[0].items[0].branch, first.parts[0].items[0].added], [null, 'main', 2]);
  assert.deepEqual((await read(graphReader, empty)).parts[0].items, [], 'and no commit to list');
});

test('with a great many new files no line is counted, and only the first files are given', async () => {
  const { root } = repoOf();
  for (let i = 0; i < 1001; i += 1) fs.writeFileSync(path.join(root, `n${String(i).padStart(4, '0')}`), 'x\n');
  const state = await readGitState(root, within);
  assert.deepEqual([state.changed, state.files.length, state.added, state.files[0].added], [1001, 60, null, null]);
  for (const name of fs.readdirSync(root).filter((file) => /^n(000[2-9]|00[1-9]|0[1-9]|1)/.test(file))) fs.rmSync(path.join(root, name));
  for (const name of ['n0000', 'n0001']) fs.truncateSync(path.join(root, name), 9 * 1024 * 1024);
  const large = await readGitState(root, within);
  assert.deepEqual([large.changed, large.added], [2, null], 'several that are all too large to count');
  let asked = 0;
  const late = (work) => {
    asked += 1;
    return asked === 2 ? Promise.reject(new Error('late')) : work();
  };
  fs.writeFileSync(path.join(root, 'a.txt'), 'two\n');
  const slow = await readGitState(root, late);
  assert.deepEqual([slow.changed, slow.added], [3, null], 'lines that cannot be counted leave the files');
});

test('the answers of git are read as it writes them, names with spaces and tabs too', () => {
  const status = ['# branch.oid (initial)', '# branch.head (detached)', '1 .M N... 100644 100644 100644 a a file.txt', '2 R. N... 100644 100644 100644 a a R100 b c.txt', 'old.txt', '? new', '! ignored', 'u UU N... 1 2 3 4 5 6 7 c.txt', ''].join('\0');
  const read = parseStatus(status);
  assert.deepEqual([read.head, read.branch, read.upstream], [null, null, null]);
  assert.deepEqual(
    read.changes.map(({ path: file, oldPath, code, status: kind }) => [file, oldPath, code, kind]),
    [
      ['file.txt', null, ' M', 'modified'],
      ['b c.txt', 'old.txt', 'R ', 'renamed'],
      ['new', null, '??', 'untracked'],
      ['c.txt', null, 'UU', 'conflicted'],
    ],
  );
  assert.deepEqual(parseStatus('2 R. N... 1 1 1 a a R100 b').changes[0].oldPath, null, 'an answer that was cut');
  const lines = parseNumstat(['1\t2\ta\tb.txt', '-\t-\tp.png', '3\t0\t', 'from.txt', 'to.txt', '', '5\t5\t'].join('\0'));
  assert.deepEqual(
    [...lines],
    [
      ['a\tb.txt', { added: 1, removed: 2 }],
      ['p.png', { added: null, removed: null }],
      ['to.txt', { added: 3, removed: 0 }],
      ['', { added: 5, removed: 5 }],
    ],
  );
  assert.deepEqual([sideOf({ status: 'conflicted' }), sideOf({ staged: true, worktreeStatus: ' ' }), sideOf({ staged: false, worktreeStatus: 'M' })], ['merge', 'staged', 'unstaged']);
});

test('what cannot be read is told as what it is', async () => {
  const { base, root } = repoOf();
  const gone = path.join(base, 'gone');
  await assert.rejects(readGit(gone, ['status']), { message: 'The folder gone is not there.' });
  await assert.rejects(readWorktrees(gone), { message: 'The folder gone is not there.' });
  await assert.rejects(gitDays(gone, createCounter(NOW), within), { message: 'The folder gone is not there.' });
  await assert.rejects(readGit(root, ['log', 'nothing']), /ambiguous argument|unknown revision/);
  const before = process.env.PATH;
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'overview-bin-'));
  made.push(bin);
  process.env.PATH = bin;
  try {
    await assert.rejects(readGit(root, ['status']), { message: 'Git is not installed on this computer, or not on its PATH.' });
  } finally {
    process.env.PATH = before;
  }
});

test('the last commits, with their refs, from every branch', async () => {
  const { root } = repoOf();
  git(root, 'tag', 'v1');
  git(root, 'checkout', '--quiet', '-b', 'feat/x');
  commit(root, { 'b.txt': 'x\n' }, 'a subject\n\nand a body');
  git(root, 'stash', 'list');
  const { parts, watched } = await read(graphReader, root);
  const [top, first] = parts[0].items;
  assert.deepEqual([parts[0].total, watched], [2, [['git', root]]]);
  assert.deepEqual([top.subject, top.author, top.parents, top.refs], ['a subject', 'Test', [first.hash], [{ kind: 'head', name: 'feat/x' }]]);
  assert.deepEqual(first.refs.map(({ kind, name }) => `${kind}:${name}`).sort(), ['branch:main', 'remote:origin/main', 'tag:v1']);
  assert.ok(top.at > 0 && top.at % 1000 === 0);
  assert.deepEqual(commitOf(['h', '', 'A', '7', 'HEAD, refs/remotes/origin/HEAD, refs/stash', 's', 't'].join('\n')), { hash: 'h', author: 'A', subject: 's t', parents: [], at: 7000, refs: [{ kind: 'head', name: 'HEAD' }] });
  assert.deepEqual(commitOf(''), { hash: '', author: '', subject: '', parents: [], at: 0, refs: [] });
});

test('the days of the commits count each once over the clones, by the day it was written', async () => {
  const { base, root, origin } = repoOf();
  const at = (day, author = day) => {
    process.env.GIT_COMMITTER_DATE = `${day}T10:00:00Z`;
    process.env.GIT_AUTHOR_DATE = `${author}T10:00:00Z`;
  };
  try {
    at('2025-01-01');
    commit(root, { 'b.txt': '1\n' });
    at('2026-12-23');
    commit(root, { 'b.txt': '2\n' });
    at('2026-12-24', '2026-12-22');
    commit(root, { 'b.txt': '3\n' });
    at('2026-12-24', '2024-01-01');
    commit(root, { 'b.txt': '4\n' });
  } finally {
    delete process.env.GIT_COMMITTER_DATE;
    delete process.env.GIT_AUTHOR_DATE;
  }
  git(root, 'push', '--quiet', 'origin', 'main');
  const clone = path.join(base, 'clone');
  git(base, 'clone', '--quiet', origin, clone);
  const { value, parts } = await read(daysReader, root, { folders: [clone], last: { value: { parts: [{ key: 'x', readAt: 1 }] }, readAt: 1 } });
  assert.equal(value.today, '2026-12-24');
  assert.match(value.from, /^2026-0[67]-\d\d$/);
  const all = parts.flatMap(({ items }) => items).filter(({ day }) => ['2026-12-22', '2026-12-23'].includes(day));
  assert.deepEqual(
    all.sort((a, b) => a.day.localeCompare(b.day)),
    [
      { day: '2026-12-22', count: 1 },
      { day: '2026-12-23', count: 1 },
    ],
  );
  const none = await daysReader.read({ id: 'p1', root: base, folders: [] }, { now: () => NOW, last: null, repos: async () => [], soFar() {}, watch: async () => {} });
  assert.deepEqual(none, { missing: 'No repositories' });
});

test('the worktrees of a repository with the sessions that run in them; a repository with one folder has none', async () => {
  const repo = repoOf();
  assert.deepEqual((await read(worktreesReader({ running: () => [] }), repo.root)).parts[0].items, []);
  const one = worktree(repo, 'one');
  const inside = path.join(one, 'inside');
  git(repo.root, 'worktree', 'add', '--quiet', '-b', 'inside', inside);
  git(repo.root, 'worktree', 'lock', inside);
  git(repo.root, 'worktree', 'add', '--quiet', '--detach', path.join(repo.base, 'aside'));
  const gone = worktree(repo, 'gone');
  fs.rmSync(gone, { recursive: true });
  const broken = worktree(repo, 'broken');
  fs.writeFileSync(path.join(broken, '.git'), 'gitdir: /nowhere\n');
  fs.writeFileSync(path.join(one, 'n.txt'), 'x\n');
  git(one, 'branch', '--set-upstream-to=main');
  const sessions = [
    { id: 'a', title: 'A', folder: one },
    { id: 'b', title: 'B', folder: path.join(inside, 'src') },
    { id: 'c', title: 'C', folder: one },
    { id: 'd', title: 'D', folder: '/elsewhere' },
  ];
  const { parts, watched } = await read(worktreesReader({ running: () => sessions }), repo.root, { folders: [one, repo.base] });
  const items = Object.fromEntries(parts[0].items.map((item) => [item.name, item]));
  const brief = (name) => {
    const { branch, isMain, isLocked, isMissing, isModified, sessions: here } = items[name];
    return [branch, isMain, isLocked, isMissing, isModified, here.map(({ id }) => id)];
  };
  assert.deepEqual(brief('repo'), ['main', true, false, false, false, []]);
  assert.deepEqual(brief('one'), ['one', false, false, false, true, ['a', 'c']]);
  assert.deepEqual(brief('inside'), ['inside', false, true, false, false, ['b']]);
  assert.deepEqual(brief('aside'), [null, false, false, false, false, []], 'on no branch');
  assert.deepEqual(brief('gone'), ['gone', false, false, true, null, []]);
  assert.deepEqual([items.one.upstream, items.inside.upstream, items.gone.upstream], [{ name: 'main', ahead: 0, behind: 0 }, null, null]);
  assert.deepEqual(brief('broken'), ['broken', false, false, false, null, []], 'one that is broken is given too');
  assert.deepEqual(
    watched,
    [
      ['git', repo.root],
      ['git', one],
    ],
    'a folder of the project that is one of them is watched',
  );
});

test('a session in a folder that does not answer is in the worktree its path names, and does not stop the others', async (t) => {
  const repo = repoOf();
  const one = worktree(repo, 'one');
  const { opendir } = fs.promises;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const hung = path.join(one, 'mounted');
  t.mock.method(fs.promises, 'opendir', (folder) => {
    if (folder !== hung) return opendir(folder);
    setImmediate(() => t.mock.timers.tick(10_000));
    return new Promise(() => {});
  });
  const { parts } = await read(worktreesReader({ running: () => [{ id: 'a', title: 'A', folder: hung }] }), repo.root);
  assert.deepEqual(
    parts[0].items.map(({ name, sessions }) => [name, sessions.length]),
    [
      ['repo', 0],
      ['one', 1],
    ],
  );
});

test('a repository whose files go while it is read has no last fetch; how often its files are looked at depends on the system', async () => {
  const { root } = repoOf();
  let asked = 0;
  const going = (work) => {
    asked += 1;
    if (asked === 2) fs.rmSync(path.join(root, '.git'), { recursive: true });
    return work();
  };
  const { upstream, fetchedAt } = await readGitState(root, going);
  assert.deepEqual([upstream.name, fetchedAt], ['origin/main', null]);
  assert.deepEqual([filesMsOn('linux'), filesMsOn('darwin'), filesMsOn('win32')], [60_000, 300_000, 300_000], 'where no edit is seen, every minute');
});

test('the branches that are merged: by history or by content, and none that is new, locked or has work of its own', async () => {
  const repo = repoOf({ 'a.txt': '1\n2\n3\n' });
  const { root } = repo;
  assert.deepEqual((await read(mergedReader, root)).parts[0], { ...(await read(mergedReader, root)).parts[0], items: [], total: 0 });
  const add = (name, files) => {
    const folder = worktree(repo, name);
    if (files) commit(folder, files, name);
    return folder;
  };
  const byHistory = add('by-history', { 'h.txt': 'h\n' });
  const squashed = add('squashed', { 's.txt': 's\n' });
  add('new');
  add('working', { 'w.txt': 'w\n' });
  const locked = add('locked', { 'l.txt': 'l\n' });
  git(root, 'merge', '--quiet', '--no-ff', '-m', 'merge', 'by-history', 'locked');
  git(root, 'worktree', 'lock', locked);
  fs.writeFileSync(path.join(root, 's.txt'), 's\n');
  git(root, 'add', 's.txt');
  git(root, 'commit', '--quiet', '-m', 'squash');
  git(root, 'worktree', 'add', '--quiet', '--detach', path.join(repo.base, 'detached'));
  git(root, 'push', '--quiet', 'origin', 'main');
  const objects = git(root, 'count-objects');
  const { parts, watched } = await read(mergedReader, root);
  const [{ items }] = parts;
  assert.deepEqual(items.map(({ branch }) => branch).sort(), ['by-history', 'squashed']);
  assert.deepEqual(items.map(({ path: folder }) => folder).sort(), [byHistory, squashed].sort());
  assert.deepEqual([...new Set(items.map(({ base, repository }) => `${base} ${repository}`))], [`origin/main ${root}`]);
  assert.equal(git(root, 'count-objects'), objects, 'nothing is written in the repository');
  assert.deepEqual(watched, [['git', root]]);
  const [first] = items;
  assert.equal(first.head, git(root, 'rev-parse', first.branch).trim());
});

test('the objects of a comparison go to a folder of their own, and nothing is fetched for them', async () => {
  const { root } = repoOf();
  let scratch;
  await assert.rejects(
    withScratchObjects(root, async (env) => {
      scratch = env.GIT_OBJECT_DIRECTORY;
      assert.ok(fs.statSync(scratch).isDirectory());
      assert.deepEqual([env.GIT_NO_LAZY_FETCH, JSON.parse(env.GIT_ALTERNATE_OBJECT_DIRECTORIES)], ['1', path.join(root, '.git', 'objects')]);
      throw new Error('no');
    }),
    /no/,
  );
  assert.equal(fs.existsSync(scratch), false);
});

test('git takes no longer than the time of its repository', async () => {
  const { root } = repoOf();
  const limit = startTimeLimit(60_000, 'late');
  limit.end();
  await assert.rejects(readCheckout(root, 'folders', limit.within), { message: 'late' });
  assert.deepEqual(names((await readGitState(root, within)).files), []);
});
