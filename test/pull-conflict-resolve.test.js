// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Resolving the conflicts of a pull request or merge request (src/main/pull-conflict-resolve.ts, pull-conflict-push.ts)
// on real throwaway repositories: a bare one holds the request's ref and its branch, which gets the merge commit; gh
// and glab are fakes.
const srcPaths = require('../testing/paths');
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { rig, ok, refused } = require('../testing/gitlab-mr-rig');
const { haveGit, makeRepo, rmrf } = require('./helpers/git-actions-rig');

const git = require(srcPaths.file('git'));
const pr = require(srcPaths.file('pull-requests'));
const { asItEnded, resolveText, sidesAtEnd } = require(srcPaths.file('src/main/pull-conflict-parse'));
const { conflicts } = require(srcPaths.file('src/main/pull-request-conflicts'));
const { resolveConflicts } = require(srcPaths.file('src/main/pull-conflict-resolve'));
const { pushTarget } = require(srcPaths.file('src/main/pull-conflict-push'));
const github = require(srcPaths.file('ipc/github'));

const skip = !haveGit;
const made = [];
let glab = null;
afterEach(() => {
  glab?.stop();
  glab = null;
  pr.init({});
  rmrf(...made.splice(0));
});

const HEAD = { branch: 'feature', repo: 'acme/widgets', state: 'open' };

/** The GitHub the resolution sees: the project's remote, and what the API says of the request's branch. */
function forge(head = HEAD, { url = 'git@github.com:acme/widgets.git', result } = {}) {
  pr.init({
    git: { remoteList: async () => [{ name: 'origin', url }], configListIncludes: async () => [] },
    runGh: async () => result ?? { code: 0, stderr: '', stdout: JSON.stringify(head) },
  });
}

async function commit(repo, files, message) {
  for (const [name, text] of Object.entries(files)) {
    if (text === null) fs.rmSync(path.join(repo, name));
    else fs.writeFileSync(path.join(repo, name), text);
  }
  await git.run(['add', '-A'], repo);
  await git.run(['commit', '-q', '--no-gpg-sign', '-m', message], repo);
}

/** `main` and the branch `feature` (pull and merge request 7) gone apart, both on the bare origin. */
async function diverged({ start, ours, theirs }) {
  const repo = await makeRepo('axiboard-resolve-');
  made.push(repo);
  await git.run(['config', 'commit.gpgsign', 'false'], repo);
  await commit(repo, start, 'start');
  // Bare repositories named as the forge names them: the project's, and someone's fork of it.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-resolve-origin-'));
  made.push(root);
  const bare = path.join(root, 'acme', 'widgets.git');
  const fork = path.join(root, 'someone', 'widgets.git');
  await git.run(['init', '-q', '--bare', '-b', 'main', bare], repo);
  await git.run(['remote', 'add', 'origin', bare], repo);
  await git.run(['checkout', '-q', '-b', 'feature'], repo);
  await commit(repo, theirs, 'theirs');
  await git.run(['push', '-q', 'origin', 'feature', 'feature:refs/pull/7/head', 'feature:refs/merge-requests/7/head'], repo);
  await git.run(['checkout', '-q', 'main'], repo);
  await commit(repo, ours, 'ours');
  await git.run(['push', '-q', 'origin', 'main'], repo);
  await git.run(['clone', '-q', '--bare', bare, fork], repo);
  forge();
  return { repo, bare, fork };
}

const SIMPLE = { start: { f: 'a\nb\nc\n' }, ours: { f: 'a\nM\nc\n' }, theirs: { f: 'a\nS\nc\n' } };
const ASK = { forge: 'github', number: 7, base: 'main' };
const pick = (choice) => [{ path: 'f', blocks: [choice] }];

/** The resolution of what was read, as the page sends it. */
async function resolve(repo, files, extra = {}) {
  const { commits } = await conflicts(repo, ASK);
  return resolveConflicts(repo, { ...ASK, commits, files, ...extra });
}

const fileAt = (bare, ref, name) => git.runRaw(['cat-file', 'blob', `${ref}:${name}`], bare);

test('the choice of each conflict is committed as a merge and pushed to the branch, the repository left as it was', { skip }, async () => {
  const { repo, bare } = await diverged(SIMPLE);
  const [main, feature] = [await git.run(['rev-parse', 'main'], repo), await git.run(['rev-parse', 'feature'], repo)];
  const answer = await resolve(repo, pick('both'));
  assert.deepEqual(answer, { ok: true, branch: 'feature', commit: await git.run(['rev-parse', 'feature'], bare) });
  assert.equal(await fileAt(bare, 'feature', 'f'), 'a\nM\nS\nc\n');
  assert.equal(await git.run(['log', '-1', '--format=%P|%s', 'feature'], bare), `${feature} ${main}|Merge branch 'main' into feature`);
  assert.equal(await git.run(['rev-parse', 'feature'], repo), feature);
  assert.equal(await git.run(['status', '--porcelain'], repo), '');
});

test('typed text keeps the bytes around it, and the line endings of the file', { skip }, async () => {
  const crlf = (text) => ({ f: Buffer.from(text.replaceAll('\n', '\r\n'), 'latin1') });
  const { repo, bare } = await diverged({ start: crlf('é\nb\nc\n'), ours: crlf('é\nM\nc\n'), theirs: crlf('é\nS\nc\n') });
  assert.equal((await conflicts(repo, ASK)).files[0].editable, false);
  await resolve(repo, pick({ text: 'è\nx\n' }));
  const bytes = await git.runRaw(['cat-file', 'blob', 'feature:f'], bare, { encoding: 'latin1' });
  assert.equal(bytes, Buffer.concat([Buffer.from('é\r\n', 'latin1'), Buffer.from('è\r\nx\r\n', 'utf8'), Buffer.from('c\r\n')]).toString('latin1'));
});

test('a file is taken from one side, or deleted as that side did', { skip }, async () => {
  const sides = {
    start: { gone: 'g\n', bin: 'a\0b\n' },
    ours: { gone: 'changed\n', bin: 'a\0ours\n' },
    theirs: { gone: null, bin: 'a\0theirs\n' },
  };
  const { repo, bare } = await diverged(sides);
  const read = await conflicts(repo, ASK);
  const by = Object.fromEntries(read.files.map((file) => [file.path, file]));
  assert.deepEqual([by.gone.resolve, by.gone.gone, by.bin.resolve, by.bin.gone], ['sides', 'theirs', 'sides', undefined]);
  await resolve(repo, [
    { path: 'gone', side: 'theirs' },
    { path: 'bin', side: 'ours' },
  ]);
  assert.equal(await git.run(['ls-tree', '--name-only', 'feature'], bare), 'README.md\nbin');
  assert.equal(await fileAt(bare, 'feature', 'bin'), 'a\0ours\n');
});

test('a file the target no longer has is kept or deleted', { skip }, async () => {
  const { repo, bare } = await diverged({ start: { gone: 'g\n' }, ours: { gone: null }, theirs: { gone: 'changed\n' } });
  assert.equal((await conflicts(repo, ASK)).files[0].gone, 'ours');
  await resolve(repo, [{ path: 'gone', side: 'ours' }]);
  assert.equal(await git.run(['ls-tree', '--name-only', 'feature'], bare), 'README.md');
});

test('a rename conflict is not resolved by hand', { skip }, async () => {
  const text = 'one\ntwo\nthree\n';
  const { repo } = await diverged({ start: { h: text }, ours: { h: null, h1: text }, theirs: { h: null, h2: text } });
  const read = await conflicts(repo, ASK);
  assert.ok(read.files.every((file) => !file.resolve));
  const answer = await resolve(
    repo,
    read.files.map((file) => ({ path: file.path, side: 'ours' })),
  );
  assert.match(answer.error, /cannot be resolved here/);
});

test('nothing is pushed for choices that do not fit what was read', { skip }, async () => {
  const { repo, bare } = await diverged(SIMPLE);
  const before = await git.run(['rev-parse', 'feature'], bare);
  assert.match((await resolve(repo, [])).error, /no choice for f/);
  assert.match((await resolve(repo, pick('ours').concat([]), { files: [{ path: 'f', blocks: ['ours', 'ours'] }] })).error, /do not match/);
  assert.equal((await resolve(repo, pick('ours'), { commits: { base: 'x', head: 'y' } })).code, 'moved');
  for (const files of [null, [null], [{ path: '' }], [{ path: 'f' }], [{ path: 'f', blocks: ['mine'] }], [{ path: 'f', blocks: [{ text: 1 }] }], Array.from({ length: 101 }, () => ({ path: 'f', side: 'ours' }))]) {
    assert.equal((await resolveConflicts(repo, { ...ASK, files })).code, 'bad-request');
  }
  assert.equal((await resolveConflicts(repo, { ...ASK, base: '', files: [] })).code, 'bad-request');
  assert.equal((await resolveConflicts(repo, { ...ASK, base: 'nowhere', files: [] })).code, 'git-failed');
  assert.equal(await git.run(['rev-parse', 'feature'], bare), before);
});

test('a request whose branch cannot be told or reached is refused', { skip }, async () => {
  const { repo } = await diverged(SIMPLE);
  const { commits } = await conflicts(repo, ASK);
  const send = () => resolveConflicts(repo, { ...ASK, commits, files: pick('ours') });
  forge({ ...HEAD, state: 'closed' });
  assert.equal((await send()).code, 'closed');
  for (const head of [
    { ...HEAD, repo: null },
    { ...HEAD, repo: 'no slug' },
    { ...HEAD, branch: 'a:b' },
    { ...HEAD, branch: 7 },
  ]) {
    forge(head);
    assert.match((await send()).error, /could not be read/);
  }
  forge({ ...HEAD, repo: 'someone/widgets' }, { url: 'git@github.com:other/thing.git' });
  assert.equal((await send()).code, 'no-remote');
  forge(HEAD, { result: { code: 1, stderr: 'HTTP 404', stdout: '' } });
  assert.ok((await send()).error);
});

test("a fork's branch is pushed to the fork, and a push it refuses is told", { skip }, async () => {
  const { repo, bare, fork } = await diverged(SIMPLE);
  const before = await git.run(['rev-parse', 'feature'], bare);
  forge({ ...HEAD, repo: 'someone/widgets' });
  const answer = await resolve(repo, pick('ours'));
  assert.equal(await git.run(['rev-parse', 'feature'], fork), answer.commit);
  assert.equal(await git.run(['rev-parse', 'feature'], bare), before);
  forge({ ...HEAD, repo: 'nobody/widgets' });
  const refusal = await resolve(repo, pick('ours'));
  assert.equal(refusal.code, 'git-failed');
  assert.match(refusal.error, /nobody/);
});

test('a push that a pre-push hook refuses on standard output says what the hook said', { skip: skip || (process.platform === 'win32' && 'the hook is a shell script') }, async () => {
  const { repo, bare } = await diverged(SIMPLE);
  const before = await git.run(['rev-parse', 'feature'], bare);
  const hooks = path.join(repo, '.git', 'hooks');
  fs.mkdirSync(hooks, { recursive: true });
  fs.writeFileSync(path.join(hooks, 'pre-push'), '#!/bin/sh\necho "the checks failed: fetch first"\nexit 1\n', { mode: 0o755 });
  await git.run(['config', 'core.hooksPath', hooks], repo);
  const answer = await resolve(repo, pick('ours'));
  // The hook's own words are not read as git's: it is not a branch that moved.
  assert.equal(answer.code, 'git-failed');
  assert.match(answer.error, /the checks failed/);
  assert.equal(await git.run(['rev-parse', 'feature'], bare), before);
});

test('a branch that moved before the ref of the request did is not overwritten, and the answer says to read again', { skip }, async () => {
  const { repo, bare } = await diverged(SIMPLE);
  await git.run(['checkout', '-q', 'feature'], repo);
  await commit(repo, { g: 'more\n' }, 'more');
  await git.run(['push', '-q', 'origin', 'feature'], repo);
  await git.run(['checkout', '-q', 'main'], repo);
  const before = await git.run(['rev-parse', 'feature'], bare);
  assert.equal((await resolve(repo, pick('ours'))).code, 'moved');
  assert.equal(await git.run(['rev-parse', 'feature'], bare), before);
});

test('the commit is signed when the user signs theirs', { skip }, async () => {
  const { repo, bare } = await diverged(SIMPLE);
  const before = await git.run(['rev-parse', 'feature'], bare);
  await git.run(['config', 'commit.gpgsign', 'true'], repo);
  await git.run(['config', 'gpg.program', 'false'], repo);
  await git.run(['config', 'gpg.format', 'openpgp'], repo);
  const answer = await resolve(repo, pick('ours'));
  assert.match(answer.error, /gpg|sign/i);
  assert.equal(await git.run(['rev-parse', 'feature'], bare), before);
});

const MR = { source_branch: 'feature', source_project_id: 1, target_project_id: 1, state: 'opened' };
const gitlabRig = (mr, project = ok({ path_with_namespace: 'someone/widgets' })) =>
  rig([
    [/merge_requests\/7$/, typeof mr === 'function' ? mr : ok(mr)],
    [/projects\/2$/, project],
  ]);

test("a merge request's branch is pushed the same way, to its fork when it has one", { skip }, async () => {
  const { repo, bare, fork } = await diverged(SIMPLE);
  const { commits } = await conflicts(repo, ASK);
  const send = () => resolveConflicts(repo, { ...ASK, forge: 'gitlab', commits, files: pick('theirs') });
  glab = gitlabRig({ ...MR, source_project_id: 2 }, refused(404, 'Not Found'));
  assert.ok((await send()).error);
  glab.stop();
  glab = gitlabRig(() => refused(500, 'broken'));
  assert.ok((await send()).error);
  glab.stop();
  glab = gitlabRig({ ...MR, state: 'merged' });
  assert.equal((await send()).code, 'closed');
  glab.stop();
  glab = gitlabRig({ ...MR, source_project_id: 2 });
  assert.equal((await send()).commit, await git.run(['rev-parse', 'feature'], fork));
  glab.stop();
  glab = gitlabRig(MR);
  assert.equal((await send()).branch, 'feature');
  assert.equal(await fileAt(bare, 'feature', 'f'), 'a\nS\nc\n');
});

test('a GitLab project that cannot be told stops the push', { skip }, async () => {
  const { repo } = await diverged(SIMPLE);
  const { commits } = await conflicts(repo, ASK);
  glab = rig([], { hosts: '{"hosts":[]}' });
  assert.ok((await resolveConflicts(repo, { ...ASK, forge: 'gitlab', commits, files: pick('ours') })).error);
});

test('a project that is gone by the time of the push stops it', { skip }, async () => {
  const { repo } = await diverged(SIMPLE);
  const request = { number: 7, base: 'main', remote: null, source: 'origin' };
  pr.init({ git: { remoteList: async () => [], configListIncludes: async () => [] } });
  assert.equal((await pushTarget(repo, { ...request, forge: 'github' })).failure.code, 'no-github-remote');
  glab = rig([], { hosts: '{"hosts":[]}' });
  assert.ok((await pushTarget(repo, { ...request, forge: 'gitlab' })).failure.error);
});

test('resolved text replaces each conflict, and only when there is a choice for each', () => {
  const merged = ['a', '<<<<<<< AAA', 'o', '||||||| x', 'w', '=======', 't', '>>>>>>> BBB', 'z'].join('\n');
  assert.equal(resolveText(merged, 'AAA', 'BBB', ['ours']), 'a\no\nz');
  assert.equal(resolveText(merged, 'AAA', 'BBB', ['theirs']), 'a\nt\nz');
  assert.equal(resolveText(merged, 'AAA', 'BBB', [{ text: '' }]), 'a\nz');
  assert.equal(resolveText(merged, 'AAA', 'BBB', [{ text: 'q' }]), 'a\nq\nz');
  assert.equal(resolveText(merged, 'AAA', 'BBB', [{ text: '\n' }]), 'a\n\nz');
  assert.equal(resolveText(merged, 'AAA', 'BBB', []), null);
  assert.equal(resolveText('a', 'AAA', 'BBB', []), null);
});

test('which sides end a resolved file, and how', () => {
  const merged = ['a', '<<<<<<< AAA', 'o', '=======', 't', '>>>>>>> BBB', ''].join('\n');
  const at = (choice, text = merged) => sidesAtEnd(text, 'AAA', 'BBB', [choice]);
  assert.deepEqual([at('ours'), at('theirs'), at('both'), at({ text: 'q' })], [['ours'], ['theirs'], ['theirs'], ['ours', 'theirs']]);
  // A text typed away, or with an end of its own; a file that goes on after the conflict; no conflict at all.
  assert.deepEqual([at({ text: '' }), at({ text: 'q\n' }), at('ours', `${merged}z\n`), at('ours', `${merged}\n`), at('ours', 'a\n')], [[], [], [], [], []]);
  assert.deepEqual(at('both', merged.replace('\nt\n', '\n')), ['ours']);
  assert.deepEqual([asItEnded('a\no\n', []), asItEnded('a\no\n', ['o']), asItEnded('a\r\no\r\n', ['o'])], ['a\no\n', 'a\no', 'a\r\no']);
  // A side that ends its file with a line end, one that is empty, and a carriage return that is the side's own.
  assert.deepEqual([asItEnded('o\n', ['o', 't\n']), asItEnded('o\n', ['']), asItEnded('o', ['o']), asItEnded('o\r\n', ['o\r'])], ['o\n', 'o\n', 'o', 'o\r']);
});

test('a text typed for a conflict whose sides have both kinds of line end keeps the end of each line', () => {
  const merged = ['a', '<<<<<<< AAA', 'M\r', 'N', '=======', 'S\r', '>>>>>>> BBB', 'z', ''].join('\n');
  const put = (text) => resolveText(merged, 'AAA', 'BBB', [{ text }]);
  // The line that is new stands where one with LF did.
  assert.equal(put('M\nNew\nS'), 'a\nM\r\nNew\nS\r\nz\n');
  assert.equal(put('M\nN\n'), 'a\nM\r\nN\nz\n');
  assert.equal(put(''), 'a\nz\n');
});

/** A file with no line end at its end, changed in its last line on both sides. */
const bare = (eol) => ({
  start: { f: ['alpha', 'beta', 'gamma'].join(eol) },
  ours: { f: ['alpha', 'beta', 'gamma main'].join(eol) },
  theirs: { f: ['alpha', 'beta', 'gamma branch'].join(eol) },
});

test('a side taken at the end of a file with no last line end adds none', { skip }, async () => {
  for (const [eol, choice, last] of [
    ['\n', 'ours', ['gamma main']],
    ['\r\n', 'theirs', ['gamma branch']],
    ['\n', 'both', ['gamma main', 'gamma branch']],
    ['\r\n', { text: 'typed' }, ['typed']],
  ]) {
    const { repo, bare: origin } = await diverged(bare(eol));
    assert.equal((await resolve(repo, pick(choice))).ok, true);
    assert.equal(await fileAt(origin, 'feature', 'f'), ['alpha', 'beta', ...last].join(eol));
  }
});

test('the side a conflict takes keeps its own line end, whatever the other one has', { skip }, async () => {
  const files = { start: { f: 'a\nb\n' }, ours: { f: 'a\nM\n' }, theirs: { f: 'a\nS' } };
  for (const [choice, expected] of [
    ['ours', 'a\nM\n'],
    ['theirs', 'a\nS'],
  ]) {
    const { repo, bare: origin } = await diverged(files);
    assert.equal((await resolve(repo, pick(choice))).ok, true);
    assert.equal(await fileAt(origin, 'feature', 'f'), expected);
  }
});

test('a file one side renamed is taken as that side has it, its bytes and its end', { skip }, async () => {
  const lines = (last) => ['a', 'b', 'c', 'd', 'e', 'f', 'g', last].join('\n');
  const text = await diverged({ start: { f: lines('h\n') }, ours: { f: null, f2: lines('M\n') }, theirs: { f: lines('S') } });
  assert.equal((await resolve(text.repo, [{ path: 'f2', blocks: ['theirs'] }])).ok, true);
  assert.equal(await fileAt(text.bare, 'feature', 'f2'), lines('S'));

  const binary = await diverged({ start: { f: `a\0\n${lines('h\n')}` }, ours: { f: null, f2: `a\0\n${lines('M\n')}` }, theirs: { f: `a\0\n${lines('S\n')}` } });
  const [file] = (await conflicts(binary.repo, ASK)).files;
  assert.deepEqual([file.path, file.resolve, file.gone], ['f2', 'sides', undefined]);
  assert.equal((await resolve(binary.repo, [{ path: 'f2', side: 'theirs' }])).ok, true);
  assert.equal(await fileAt(binary.bare, 'feature', 'f2'), `a\0\n${lines('S\n')}`);
});

test('a carriage return inside a line stops the typing of a text, and stays when a side is taken', { skip }, async () => {
  const { repo, bare: origin } = await diverged({ start: { f: 'a\nb\n' }, ours: { f: 'a\nmain\rOVER\n' }, theirs: { f: 'a\nS\n' } });
  const [file] = (await conflicts(repo, ASK)).files;
  assert.equal(file.editable, false);
  assert.match(file.messages.at(-1), /carriage return/);
  await resolve(repo, pick('ours'));
  assert.equal(await fileAt(origin, 'feature', 'f'), 'a\nmain\rOVER\n');
});

test('the page resolves through its own channel', async () => {
  const handlers = new Map();
  const same =
    (handler) =>
    (event, ...args) =>
      handler(...args);
  github.register({ handle: (name, handler) => handlers.set(name, handler), on: () => {} }, { guarded: same, guardedEvent: (handler) => handler }, () => ({ projects: { requireGitFolder: () => ({ path: '/code/widgets' }) } }));
  assert.equal((await handlers.get('resolve-pull-conflicts')({}, 'p1', '/code/widgets', {})).code, 'bad-request');
});
