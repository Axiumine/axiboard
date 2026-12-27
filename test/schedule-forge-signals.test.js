// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The failed checks and the pull or merge requests of a condition: real repositories whose remotes name GitHub or
// GitLab, with a gh and a glab that answer from the test. Nothing reaches the network.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { run } = require(srcPaths.file('git-exec'));
const pr = require(srcPaths.file('pull-requests'));
const gitlab = require('../testing/gitlab-fake');
const { readSignals } = require(srcPaths.file('schedules/signals'));
const { mergeState, newsOf } = require(srcPaths.file('schedules/condition'));

const BOTH = { commits: false, checks: true, pulls: true, command: null };
const CHECKS = { ...BOTH, pulls: false };
const PULLS = { ...BOTH, checks: false };

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-forge-')));
test.after(() => fs.rmSync(root, { recursive: true, force: true }));
Object.assign(process.env, { GIT_CONFIG_GLOBAL: path.join(root, 'none'), GIT_CONFIG_SYSTEM: path.join(root, 'none') });
test.afterEach(() => {
  pr.init({});
  gitlab.uninstall();
});

const GITHUB = 'https://github.com/acme/widgets.git';
const GITLAB = 'git@gitlab.com:acme/widgets.git';
let made = 0;
/** A repository with `url` as its origin; with none, no remote. */
async function repo(url) {
  made += 1;
  const dir = path.join(root, `repo-${made}`);
  fs.mkdirSync(dir);
  await run(['init', '-q'], dir);
  if (url) await run(['remote', 'add', 'origin', url], dir);
  return dir;
}
const read = (condition, ...folders) => readSignals(condition, { cwd: folders[0], folders }, process.env);

/** gh answers with `answer()`, a result of `gh api graphql`; the calls are returned. */
function fakeGh(answer) {
  const calls = [];
  pr.init({
    runGh: async (args, opts) => {
      calls.push({ args, input: JSON.parse(opts.input) });
      return answer();
    },
  });
  return calls;
}
const rollup = (state) => ({ statusCheckRollup: state && { state } });
const pull = (sha, updatedAt, state) => ({ updatedAt, headRefOid: sha, commits: { nodes: [{ commit: rollup(state) }] } });
const github = (branch, pulls) => () => ({
  code: 0,
  stderr: '',
  stdout: JSON.stringify({ data: { repository: { defaultBranchRef: branch && { target: branch }, pullRequests: { nodes: pulls } } } }),
});
const head = (oid, state) => ({ oid, ...rollup(state) });

test('GitHub: the failed heads of the default branch and of the open pull requests, and the newest update', async () => {
  const calls = fakeGh(github(head('main', 'FAILURE'), [pull('one', '2026-12-01T10:00:00Z', 'ERROR'), pull('two', '2026-12-03T10:00:00Z', 'SUCCESS'), pull('three', '2026-12-02T10:00:00Z', null), pull('main', '2026-11-01T10:00:00Z', 'FAILURE')]));
  const dir = await repo(GITHUB);
  const { state, failures } = await read(BOTH, dir);
  assert.deepEqual(state, { [dir]: { failing: ['one', 'main'], pulls: Date.parse('2026-12-03T10:00:00Z') } });
  assert.deepEqual(failures, []);
  assert.equal(calls.length, 1, 'one query for both');
  assert.deepEqual(calls[0].input.variables, { owner: 'acme', repo: 'widgets' });
});

test('GitHub: only what the condition names is kept, and nothing found is kept as empty', async () => {
  fakeGh(github(null, []));
  const dir = await repo(GITHUB);
  assert.deepEqual((await read(CHECKS, dir)).state, { [dir]: { failing: [] } });
  assert.deepEqual((await read(PULLS, dir)).state, { [dir]: { pulls: 0 } });
});

test('GitHub: what an answer lacks counts as nothing', async () => {
  const dir = await repo(GITHUB);
  fakeGh(github(head('main', null), [{ headRefOid: 'bare' }]));
  assert.deepEqual((await read(BOTH, dir)).state, { [dir]: { failing: [], pulls: 0 } });
  fakeGh(() => ({ code: 0, stderr: '', stdout: '{"data":{"repository":{}}}' }));
  assert.deepEqual((await read(BOTH, dir)).state, { [dir]: { failing: [], pulls: 0 } });
});

test('the first pull request and the first failed check after none are news', async () => {
  const dir = await repo(GITHUB);
  fakeGh(github(head('main', 'SUCCESS'), []));
  const saved = mergeState(null, (await read(BOTH, dir)).state);
  assert.deepEqual(newsOf(saved, (await read(BOTH, dir)).state, false), []);
  fakeGh(github(head('main', 'SUCCESS'), [pull('one', '2026-12-01T10:00:00Z', 'FAILURE')]));
  assert.deepEqual(newsOf(saved, (await read(BOTH, dir)).state, false), ['failed checks', 'updated pull requests']);
});

test('GitHub: what gh cannot read is left unread, in fixed words', async () => {
  const dir = await repo(GITHUB);
  const answers = [
    [() => ({ code: 4, stdout: '', stderr: 'run gh auth login' }), 'gh is not signed in'],
    [
      () => {
        throw Object.assign(new Error('x'), { code: 'gh-missing' });
      },
      'the GitHub CLI (gh) is missing',
    ],
    [() => ({ code: 1, stdout: '', stderr: 'could not reach https://token@github.com' }), 'GitHub did not answer'],
  ];
  for (const [answer, why] of answers) {
    fakeGh(answer);
    assert.deepEqual(await read(BOTH, dir), { state: { [dir]: {} }, failures: [why] });
  }
});

test('GitLab: the newest open merge request and the newest failed pipeline', async () => {
  const calls = gitlab.install((endpoint) => gitlab.json(endpoint.startsWith('/merge_requests') ? [{ updated_at: '2026-12-02T10:00:00Z' }, { updated_at: '2026-12-01T10:00:00Z' }] : []));
  const dir = await repo(GITLAB);
  const { state, failures } = await read(BOTH, dir);
  assert.deepEqual(state, { [dir]: { pulls: Date.parse('2026-12-02T10:00:00Z'), pipelines: 0 } });
  assert.deepEqual(failures, []);
  assert.deepEqual(
    calls.filter((call) => call.args[0] === 'api').map((call) => call.args[1]),
    [`${gitlab.PROJECT}/merge_requests?state=opened&order_by=updated_at&per_page=20`, `${gitlab.PROJECT}/pipelines?status=failed&order_by=updated_at&per_page=20`],
  );
});

test('GitLab: only the failed pipelines are asked for when the condition names only the checks', async () => {
  const calls = gitlab.install(() => gitlab.json([]));
  const dir = await repo(GITLAB);
  assert.deepEqual((await read(CHECKS, dir)).state, { [dir]: { pipelines: 0 } });
  assert.equal(calls.filter((call) => call.args[0] === 'api').length, 1);
});

test('GitLab: a list that cannot be read leaves only its own mark unread', async () => {
  gitlab.install((endpoint) => (endpoint.startsWith('/merge_requests') ? null : gitlab.json([{ updated_at: '2026-12-01T10:00:00Z' }])));
  const dir = await repo(GITLAB);
  assert.deepEqual(await read(BOTH, dir), { state: { [dir]: { pipelines: Date.parse('2026-12-01T10:00:00Z') } }, failures: ['GitLab did not answer'] });
});

test('GitLab: an answer that is no list is not read', async () => {
  gitlab.install(() => gitlab.json({ message: 'odd' }));
  const dir = await repo(GITLAB);
  assert.deepEqual(await read(PULLS, dir), { state: { [dir]: {} }, failures: ['GitLab did not answer'] });
});

test('GitLab: glab signed out says so', async () => {
  gitlab.install(() => null, { hosts: { stdout: '{"hosts":[]}', stderr: '', code: 0 } });
  const dir = await repo(GITLAB);
  assert.deepEqual(await read(CHECKS, dir), { state: { [dir]: {} }, failures: ['glab is not signed in'] });
});

test('GitLab: a host that glab cannot reach is left unread, in fixed words', async () => {
  const login = { host: 'gitlab.com', state: 'error', token_source: 'keyring', error: 'x509: certificate signed by unknown authority' };
  gitlab.install(() => null, { hosts: { stdout: JSON.stringify({ hosts: [login] }), stderr: '', code: 0 } });
  const dir = await repo(GITLAB);
  assert.deepEqual(await read(CHECKS, dir), { state: { [dir]: {} }, failures: ['GitLab did not answer'] });
});

test('a repository on neither says so only when no other one is on GitHub or GitLab', async () => {
  gitlab.install(() => null, { remotes: [] });
  const none = await repo();
  assert.deepEqual(await read(BOTH, none), { state: {}, failures: ['no GitHub or GitLab remote'] });
  fakeGh(github(null, []));
  const hub = await repo(GITHUB);
  assert.deepEqual(await read(PULLS, none, hub), { state: { [hub]: { pulls: 0 } }, failures: [] });
});

test('new commits and pull requests of one repository are read together', async () => {
  const dir = await repo(GITHUB);
  // The remote's address is turned into a folder that is not there: its heads cannot be listed, and nothing goes out.
  await run(['config', `url.${path.join(root, 'gone')}.insteadOf`, GITHUB], dir);
  pr.init({ git: { remoteList: async () => [{ name: 'origin', url: GITHUB }], configListIncludes: async () => [] }, runGh: async () => github(null, [])() });
  const { state, failures } = await read({ ...PULLS, commits: true }, dir);
  assert.deepEqual(state, { [dir]: { local: [], pulls: 0 } });
  assert.deepEqual(failures, ['the remote did not answer']);
});

test('a repository whose remotes cannot be listed is not read', async () => {
  const dir = await repo(GITHUB);
  pr.init({
    git: {
      remoteList: async () => {
        throw new Error('broken');
      },
      configListIncludes: async () => [],
    },
  });
  assert.deepEqual(await read(PULLS, dir), { state: { [dir]: {} }, failures: ['Git could not read the repository'] });
});
