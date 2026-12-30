// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The nine sources of the Overview on GitHub and GitLab put together as the app does (src/main/app/overview-forge-wiring.ts,
// forge-answers.ts, overview/hub.ts, github-limit.ts), over the handlers of the tabs, with real folders and a stand-in for
// gh and glab that counts: what an opening asks, that a second one within a minute asks nothing, and what a change forgets.
const { test, before, after, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { fakeIpc, wrappers } = require('../testing/fake-ipc');
const { hubOf, NOW } = require('../testing/overview-reader-rig');
const paths = require('../testing/paths');

const pr = require(paths.file('pull-requests'));
const actions = require(paths.file('actions'));
const glab = require(paths.file('src/main/gitlab/glab'));
const { connectForgeAnswers, forgeIpc } = require(paths.file('src/main/forge-answers'));
const { forgetPullFiles } = require(paths.file('src/main/open-pull-files'));
const github = require(paths.file('ipc/github'));
const { createGitHubLimit, gitHubHostOf, gitHubResetOf } = require(paths.file('src/main/overview/github-limit'));
const { forgeAsker, forgeEdited, forgeReaders } = require(paths.file('src/main/app/overview-forge-wiring'));

const SOURCES = ['pulls', 'mine', 'overlaps', 'issues', 'myIssues', 'runs', 'health', 'deployments', 'gitlab'];
let box;
// eslint-disable-next-line sonarjs/no-os-command-from-path -- the tests run the git on PATH, in temporary repositories
const git = (...args) => execFileSync('git', args);
function repo(name, remotes) {
  const dir = path.join(box, name);
  git('init', '-q', dir);
  for (const [remote, url] of Object.entries(remotes)) git('-C', dir, 'remote', 'add', remote, url);
  return dir;
}

const project = { id: 'p1', name: 'App', root: '', folders: [] };
before(() => {
  box = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'overview-forges-')));
  project.root = path.join(box, 'notes');
  fs.mkdirSync(project.root);
  project.folders = [repo('app', { origin: 'git@github.com:me/app.git', upstream: 'git@github.com:acme/app.git' }), repo('lib', { origin: 'git@github.com:acme/lib.git' }), repo('shop', { origin: 'git@gitlab.com:group/shop.git' })];
});
after(() => {
  fs.rmSync(box, { recursive: true, force: true });
});
beforeEach(() => {
  forgetPullFiles();
});
afterEach(() => {
  mock.timers.reset();
  pr.init({});
  glab.init({});
  connectForgeAnswers(null);
});

const json = (body) => ({ code: 0, stderr: '', stdout: JSON.stringify(body) });
const rest = (body) => ({ code: 0, stderr: '', stdout: `HTTP/2.0 200 OK\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(body)}` });
const NONE = { nodes: [], totalCount: 0, issueCount: 0, count: 0, pageInfo: { hasNextPage: false } };

/** A GitHub and a GitLab with nothing in their repositories, whatever is asked. `calls` has one word for each question. */
function services() {
  const calls = [];
  const names = (variables) =>
    Object.fromEntries(
      Object.keys(variables)
        .filter((name) => /^r\d+o$/.test(name))
        .map((name) => {
          const alias = name.slice(0, -1);
          return [alias, { nameWithOwner: [variables[name], variables[`${alias}n`]].join('/'), merged: NONE, defaultBranchRef: { name: 'main' } }];
        }),
    );
  const made = { refuse: null };
  pr.init({
    runGh: async (args, opts = {}) => {
      const endpoint = args.find((arg) => arg.startsWith('repos/') || arg === 'rate_limit') ?? args[1];
      const { variables = {} } = opts.input ? JSON.parse(opts.input) : {};
      calls.push(endpoint === 'graphql' ? `gh ${variables.repo ?? 'all'}` : `gh ${endpoint}`);
      if (made.refuse) return made.refuse(endpoint);
      if (endpoint !== 'graphql') return rest({ workflow_runs: [], total_count: 0 });
      return json({ data: { repository: { pullRequests: NONE, open: NONE, deployments: NONE, environments: NONE }, list: NONE, open: NONE, closed: NONE, review: NONE, own: NONE, mine: NONE, ...names(variables) } });
    },
  });
  glab.init({
    runGlab: async (args, opts = {}) => {
      if (args[0] === 'auth') return json({ hosts: [{ host: 'gitlab.com', state: 'success', token_source: 'keyring' }] });
      calls.push(`glab ${args[1]}`);
      if (args[1] === 'graphql') {
        const { variables = {} } = JSON.parse(opts.input);
        const projects = Object.fromEntries(
          Object.keys(variables)
            .filter((name) => /^p\d+$/.test(name))
            .map((name) => [name, { fullPath: variables[name], mergeRequests: NONE }]),
        );
        return json({ data: { project: { mergeRequests: NONE, open: NONE, pipelines: NONE }, currentUser: { username: 'me', review: NONE, own: NONE }, ...projects } });
      }
      // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored at both ends with one repetition, so linear
      return rest(/^projects\/[^/]+$/.test(args[1]) ? { default_branch: 'main', path_with_namespace: 'group/shop' } : []);
    },
  });
  return Object.assign(made, { calls });
}

/** Each test has a day of its own: what is kept of the answers is of the module. */
let day = 0;

/** The app's own way from a widget to gh: the hub, the handlers behind forge-answers.ts, and the questions of the Overview alone. */
function overview({ settings = {}, chosen = null } = {}) {
  const start = NOW + ++day * 86_400_000;
  mock.timers.enable({ apis: ['Date'], now: start });
  const made = services();
  const ipc = fakeIpc();
  const projects = {
    requireGitFolder: (_id, folder) => ({ path: folder }),
    projectPullRequests: (_id, folder, opts) => pr.listOpen(folder, opts),
    projectActionsRuns: (_id, folder, opts) => actions.runs(folder, opts),
    projectActionsDeployments: (_id, folder, opts) => actions.deployments(folder, opts),
    editProjectPullRequest: async () => ({ ok: true }),
    runProjectPullRequestAction: async () => ({ ok: true }),
  };
  github.register(forgeIpc(ipc.ipcMain), wrappers, () => ({ projects, getSetting: () => settings, log: { warn() {} } }));
  const chosenRemote = (_project, service, folder) => (service === 'github' && folder === project.folders[0] ? chosen : null);
  const askForge = forgeAsker(chosenRemote);
  const limit = createGitHubLimit({ now: () => Date.now(), hostOf: (_id, folder, remote) => gitHubHostOf(folder, remote), resetOf: gitHubResetOf, warn: (message) => assert.fail(message) });
  const chosenRemotes = () => (chosen ? [{ projectId: 'p1', service: 'github', path: project.folders[0], remote: chosen }] : []);
  const rig = hubOf(forgeReaders({ db: { getSetting: () => settings } }), { project, limit, chosenRemotes, ask: (channel, ...args) => askForge(channel, args) ?? ipc.invoke(channel, ...args) });
  connectForgeAnswers({
    chosenRemote,
    edited: (channel, projectId) => {
      forgeEdited(channel);
      rig.hub.hear(channel, [projectId]);
    },
  });
  rig.clock.now = start;
  const tick = (ms) => {
    mock.timers.tick(ms);
    rig.clock.now += ms;
  };
  const open = (opts) => Promise.all(SOURCES.map(async (source) => [source, await rig.read(source, opts)]));
  const callsOf = async (work) => {
    made.calls.length = 0;
    await work();
    return made.calls.length;
  };
  return { ...rig, ...ipc, services: made, tick, open, callsOf, start };
}

test('an Overview with every widget of GitHub and GitLab, opened again within a minute, asks nothing', async () => {
  const {
    open,
    services: { calls },
    tick,
    callsOf,
    invoke,
  } = overview();
  const answers = await open();
  assert.deepEqual(
    answers.filter(([, { state }]) => state !== 'ready'),
    [],
  );
  const of = (pattern) => calls.filter((call) => pattern.test(call)).length;
  // One question to each server for what is the user's; the rest once for each repository.
  assert.equal(of(/^gh all$/), 3, 'the reviews, the issues and the default branches of github.com');
  assert.equal(of(/actions\/runs/), 4, 'two repositories, the latest runs and those of the default branch');
  assert.equal(of(/^gh (?:app|lib)$/), 8, 'the pull requests, the issues, the files and the deployments of each');
  const first = calls.length;
  tick(59_000);
  assert.equal(await callsOf(open), 0);
  assert.equal(await callsOf(() => invoke('get-pull-requests', 'p1', project.folders[0], { maxAge: 60_000 })), 0, 'the tab that opens finds the same answer');
  tick(1000);
  const again = await callsOf(open);
  assert.ok(again > 0 && again < first, `after a minute they are read again, but for the files, which hold longer: ${again} of ${first}`);
});

test('the user reads it again: every service is asked once more, but not twice within five seconds', async () => {
  const { open, tick, callsOf } = overview();
  await open();
  tick(4999);
  assert.equal(await callsOf(() => open({ force: true })), 0);
  tick(1);
  assert.ok((await callsOf(() => open({ force: true }))) > 0);
});

test('a merge through the app makes the pull requests be read again, with their files, and leaves the issues', async () => {
  const { open, invoke, callsOf, read } = overview();
  await open();
  await invoke('edit-pull-request', 'p1', project.folders[0], { kind: 'viewed' });
  assert.equal(await callsOf(open), 0, 'a file marked as viewed is in no list');
  await invoke('edit-pull-request', 'p1', project.folders[0], { kind: 'merge' });
  assert.equal(await callsOf(() => read('issues')), 0);
  for (const source of ['pulls', 'mine', 'overlaps']) assert.ok((await callsOf(() => read(source))) > 0, source);
});

test('GitHub is read from the remote the user chose, by every source', async () => {
  const {
    open,
    services: { calls },
  } = overview({ chosen: 'upstream' });
  const answers = Object.fromEntries(await open());
  for (const source of ['pulls', 'issues', 'runs', 'deployments', 'overlaps', 'mine']) assert.equal(answers[source].value.parts[0].key, 'github.com/acme/app', source);
  assert.ok(calls.includes('gh repos/acme/app/actions/runs?per_page=25&page=1') || calls.some((call) => call.includes('repos/acme/app/actions/runs')));
  assert.equal(
    calls.some((call) => call.includes('repos/me/app')),
    false,
  );
});

test("when GitHub's limit is used up its sources say until when, ask no more, and GitLab goes on", async () => {
  const { read, services: made, callsOf, tick, start } = overview();
  const limited = { code: 1, stdout: '', stderr: 'gh: API rate limit exceeded for user ID 1. (HTTP 403)' };
  made.refuse = (endpoint) => (endpoint === 'rate_limit' ? json({ resources: { graphql: { remaining: 0, reset: (start + 10 * 60_000) / 1000 } } }) : limited);
  const pulls = await read('pulls');
  assert.deepEqual(
    pulls.value.parts.map(({ service, failed }) => [service, failed?.message]),
    [
      ['github', 'GitHub can be read again from 12:10: its limit of requests is used up.'],
      ['github', 'GitHub can be read again from 12:10: its limit of requests is used up.'],
      ['gitlab', undefined],
    ],
  );
  assert.equal(await callsOf(() => read('deployments')), 0);
  assert.equal(await callsOf(() => read('gitlab')), 0, 'the merge requests are there already');
  made.refuse = null;
  tick(10 * 60_000);
  assert.deepEqual(
    (await read('pulls')).value.parts.map(({ failed }) => failed),
    [undefined, undefined, undefined],
  );
});

test('with the comparison of the pull requests off nothing is read for it', async () => {
  const { read, callsOf } = overview({ settings: { overlappingPulls: false } });
  let answer;
  assert.equal(
    await callsOf(async () => {
      answer = await read('overlaps');
    }),
    0,
  );
  assert.deepEqual([answer.state, answer.text], ['off', '“Show overlapping pull requests” is off in Settings › Features.']);
});

test('the questions that the Overview alone asks take the project and the folder first, and a channel of the app is none of them', async () => {
  const { calls } = services();
  const chosenFor = [];
  const ask = forgeAsker((...where) => {
    chosenFor.push(where);
    return null;
  });
  assert.equal(ask('get-pull-requests', ['p1', '/w/app', {}]), null);
  const many = { host: 'github.com', slugs: ['acme/lib', 7] };
  assert.deepEqual(Object.keys((await ask('get-actions-default-branches', ['p1', '/w/app', many])).repos), ['acme/lib']);
  await assert.rejects(async () => ask('get-issues-mine', ['p1', '/w/app', {}]), /No repositories were named/);
  await assert.rejects(async () => ask('get-gitlab-issues-mine', ['p1', '/w/app', { host: 'gitlab.com', slugs: 'x' }]), /No repositories were named/);
  const [, lib, shop] = project.folders;
  assert.equal((await ask('get-overlapping-pulls-all', ['p1', lib, {}])).ok, true);
  await ask('get-overlapping-pulls-all', ['p1', lib, {}]);
  assert.equal(calls.filter((call) => call === 'gh lib').length, 2, 'without an age it asks again');
  assert.equal((await ask('get-gitlab-overlapping-pulls-all', ['p1', shop, { maxAge: 60_000 }])).ok, true);
  assert.deepEqual((await ask('get-gitlab-default-branch', ['p1', shop])).branch, 'main');
  assert.deepEqual((await ask('get-gitlab-pipelines-brief', ['p1', shop, { ref: 'main', count: 20 }])).items, []);
  assert.ok(calls.some((call) => call.includes('per_page=20') && call.includes('ref=main')));
  await ask('get-gitlab-pipelines-brief', ['p1', shop, { ref: 5, count: '20' }]);
  assert.deepEqual(chosenFor.at(-1), ['p1', 'gitlab', shop]);
  assert.deepEqual(
    chosenFor.find(([, , folder]) => folder === lib),
    ['p1', 'github', lib],
  );
});

test('only a change to a pull request or a merge request forgets their files', async () => {
  const { calls } = services();
  const ask = forgeAsker(() => null);
  const readFiles = async () => {
    calls.length = 0;
    await ask('get-overlapping-pulls-all', ['p1', project.folders[1], { maxAge: 60_000 }]);
    return calls.length;
  };
  await readFiles();
  forgeEdited('edit-issue');
  forgeEdited('edit-actions');
  assert.equal(await readFiles(), 0);
  for (const channel of ['edit-pull-request', 'run-pull-request-action', 'edit-gitlab-merge-request']) {
    forgeEdited(channel);
    assert.equal(await readFiles(), 1, channel);
  }
});
