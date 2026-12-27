// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which worktrees "Remove merged" lists (src/main/worktree-merged.ts, src/main/pull-request-merged.ts): a branch that git's
// history shows as merged, one squashed or rebased into the base, one that GitHub merged. Real repositories, a fake gh.
const srcPaths = require('../testing/paths');
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const pr = require(srcPaths.file('pull-requests'));
const git = require(srcPaths.file('git'));
const merged = require(srcPaths.file('src/main/worktree-merged'));
const { PER_REQUEST, mergedPullRequests } = require(srcPaths.file('src/main/pull-request-merged'));

// Git by its full path: a test does not run what a folder of PATH might hold.
const GIT = ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'].find((file) => fs.existsSync(file));
const skip = !GIT && 'git not installed';

let base;
let app;
beforeEach(() => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-merged-')));
  app = path.join(base, 'app');
  noGitHub();
});
afterEach(() => {
  pr.init({});
  fs.rmSync(base, { recursive: true, force: true });
});

function gitIn(dir, ...args) {
  const r = spawnSync(GIT, args, { cwd: dir, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr || `git ${args[0]} failed`);
  return r.stdout.trim();
}

function commit(dir, file, text) {
  fs.writeFileSync(path.join(dir, file), text);
  gitIn(dir, 'add', file);
  gitIn(dir, 'commit', '-q', '-m', `${file} changes`);
  return gitIn(dir, 'rev-parse', 'HEAD');
}

const LINES = Array.from({ length: 12 }, (_, i) => `line ${i}`);
const withLine = (...changes) => LINES.map((line, i) => changes.find(([at]) => at === i)?.[1] ?? line).join('\n');

function makeRepo() {
  fs.mkdirSync(app);
  gitIn(app, 'init', '-q', '-b', 'main');
  for (const [key, value] of [
    ['user.email', 'test@example.com'],
    ['user.name', 'Test'],
    ['commit.gpgsign', 'false'],
  ])
    gitIn(app, 'config', key, value);
  commit(app, 'text.txt', LINES.join('\n'));
}

/** A worktree on a new branch, with a commit for each [file, text]. */
function worktreeOn(branch, ...commits) {
  const dir = path.join(base, branch);
  gitIn(app, 'worktree', 'add', '-q', '-b', branch, dir);
  for (const [file, text] of commits) commit(dir, file, text);
  return dir;
}

const noGitHub = () =>
  pr.init({
    git: { remoteList: async () => [], configListIncludes: async () => [] },
    runGh: async () => {
      throw new Error('gh is not to be asked');
    },
  });

/** A GitHub remote whose answers are `answer(request)`; gives the requests made. */
function gitHub(answer) {
  const asked = [];
  pr.init({
    git: { remoteList: async () => [{ name: 'origin', url: 'git@github.com:acme/widgets.git' }], configListIncludes: async () => [] },
    runGh: async (_args, opts) => {
      asked.push(JSON.parse(opts.input));
      return { code: 0, stderr: '', stdout: JSON.stringify(answer(asked.at(-1))) };
    },
  });
  return asked;
}
const pulls =
  (...byField) =>
  () => ({ data: { repository: Object.fromEntries(byField.map((nodes, i) => [`b${i}`, { nodes }])) } });

const listed = async (wanted) => merged.listMerged({ mainPath: app, list: await git.worktreeList(app) }, wanted);
const byBranch = (result) => Object.fromEntries(result.worktrees.map(({ branch, mergedBy, eligible, fresh }) => [branch, { mergedBy, eligible, fresh }]));

test('a branch squashed or rebased into the base is listed with how that is known, and one that is not merged is left out', { skip }, async () => {
  makeRepo();
  worktreeOn('history', ['h.txt', 'h']);
  worktreeOn('squashed', ['text.txt', withLine([2, 'two'])], ['text.txt', withLine([2, 'two'], [3, 'three'])]);
  worktreeOn('rebased', ['a.txt', 'a'], ['b.txt', 'b']);
  worktreeOn('open', ['text.txt', withLine([8, 'eight'])]);
  worktreeOn('half', ['c.txt', 'c'], ['d.txt', 'd']);
  gitIn(app, 'merge', '-q', '--no-ff', '-m', 'merge', 'history');
  gitIn(app, 'merge', '-q', '--squash', 'squashed');
  gitIn(app, 'commit', '-q', '-m', 'squash');
  gitIn(app, 'cherry-pick', 'rebased~1', 'rebased', 'half~1');
  const result = await listed('');
  assert.equal(result.base, 'main');
  assert.equal(result.note, undefined, 'no GitHub remote: nothing to say about pull requests');
  assert.deepEqual(byBranch(result), {
    history: { mergedBy: undefined, eligible: true, fresh: false },
    squashed: { mergedBy: 'content', eligible: true, fresh: false },
    rebased: { mergedBy: 'content', eligible: true, fresh: false },
  });
  assert.equal(result.worktrees.find((item) => item.branch === 'squashed').head, gitIn(app, 'rev-parse', 'squashed'));
});

test('a rebased branch is still known once the base changed the same lines again', { skip }, async () => {
  makeRepo();
  worktreeOn('rebased', ['text.txt', withLine([2, 'two'])]);
  commit(app, 'other.txt', 'x');
  gitIn(app, 'cherry-pick', 'rebased');
  commit(app, 'text.txt', withLine([2, 'another two']));
  assert.deepEqual(Object.keys(byBranch(await listed('main'))), ['rebased']);
});

test('GitHub is asked about the others alone: a pull request merged at the very commit of the branch is a proof', { skip }, async () => {
  makeRepo();
  gitIn(app, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const done = worktreeOn('done', ['a.txt', 'a']);
  worktreeOn('moved', ['b.txt', 'b']);
  worktreeOn('never', ['c.txt', 'c']);
  const head = gitIn(done, 'rev-parse', 'HEAD');
  const asked = gitHub(
    pulls(
      [
        { number: 3, headRefOid: 'f'.repeat(40) },
        { number: 7, headRefOid: head },
      ],
      [{ number: 8, headRefOid: 'e'.repeat(40) }],
      [],
    ),
  );
  const result = await listed('origin/main');
  assert.equal(asked.length, 1);
  assert.deepEqual(asked[0].variables, { owner: 'acme', repo: 'widgets', base: 'main', b0: 'done', b1: 'moved', b2: 'never' });
  assert.match(asked[0].query, /b2: pullRequests\(headRefName: \$b2, baseRefName: \$base, states: MERGED/);
  assert.deepEqual(
    result.worktrees.map(({ branch, mergedBy, pullRequest }) => [branch, mergedBy, pullRequest]),
    [['done', 'pull-request', 7]],
  );
});

test('GitHub that does not answer proves nothing, and the list says so', { skip }, async () => {
  makeRepo();
  worktreeOn('done', ['a.txt', 'a']);
  gitHub(() => ({ errors: [{ message: 'made to fail' }] }));
  const result = await listed('main');
  assert.deepEqual(result.worktrees, []);
  assert.match(result.note, /^Pull requests could not be checked: .*made to fail/);
});

test('many branches are asked about in more than one request', async () => {
  const branches = Array.from({ length: PER_REQUEST + 1 }, (_, i) => ({ branch: `b-${i}`, head: String(i) }));
  const asked = gitHub(({ variables }) =>
    pulls(
      ...Object.keys(variables)
        .filter((key) => /^b\d/.test(key))
        .map((key) => [{ number: 1, headRefOid: variables[key].slice(2) }]),
    )(),
  );
  const { found } = await mergedPullRequests('/code/widgets', 'main', branches);
  assert.equal(asked.length, 2);
  assert.equal(found.size, PER_REQUEST + 1);
  assert.deepEqual((await mergedPullRequests('/code/widgets', 'main', [])).found, new Map());
  gitHub(() => ({ data: { repository: { other: null } } }));
  assert.equal((await mergedPullRequests('/code/widgets', 'main', branches.slice(0, 1))).found.size, 0);
});

test('a worktree goes only while its branch is where the list saw it, and still merged', { skip }, async () => {
  makeRepo();
  const dir = worktreeOn('squashed', ['text.txt', withLine([2, 'two'])], ['text.txt', withLine([2, 'two'], [3, 'three'])]);
  gitIn(app, 'merge', '-q', '--squash', 'squashed');
  gitIn(app, 'commit', '-q', '-m', 'squash');
  const head = gitIn(dir, 'rev-parse', 'HEAD');
  assert.equal(await merged.mergedNoMore(app, { branch: 'squashed', head }, { base: 'main', head }), '');
  assert.match(await merged.mergedNoMore(app, { branch: 'squashed', head: 'other' }, { base: 'main', head }), /has other commits since the list was made/);
  gitIn(app, 'reset', '-q', '--hard', 'HEAD~1');
  assert.match(await merged.mergedNoMore(app, { branch: 'squashed', head }, { base: 'main', head }), /no longer known to be merged into main/);
});

test('a branch is deleted with its upstream, and not when it moved', { skip }, async () => {
  makeRepo();
  gitIn(app, 'branch', 'gone');
  gitIn(app, 'branch', 'moved');
  const head = gitIn(app, 'rev-parse', 'gone');
  gitIn(app, 'config', 'branch.gone.remote', 'origin');
  await merged.deleteMergedBranch(app, 'gone', head);
  assert.equal(gitIn(app, 'branch', '--list', 'gone'), '');
  assert.doesNotMatch(gitIn(app, 'config', '--list'), /branch\.gone/);
  gitIn(app, 'branch', '-f', 'moved', commit(app, 'more.txt', 'more'));
  await assert.rejects(merged.deleteMergedBranch(app, 'moved', head));
  assert.notEqual(gitIn(app, 'branch', '--list', 'moved'), '');
});
