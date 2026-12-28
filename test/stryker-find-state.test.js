// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which run the mutation job takes its incremental results from (testing/stryker/find-state.mts), and that the action
// and the workflows that use it give it what it needs.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const ASKED = { api: 'https://api.example', repository: 'acme/widgets', token: 't', name: 'stryker-incremental' };

const artifact = (run, at, more = {}) => ({ created_at: at, expired: false, workflow_run: { id: run, repository_id: 1, head_repository_id: 1 }, ...more });
const RUNS = {
  2: { event: 'pull_request', path: '.github/workflows/fast.yml' },
  3: { event: 'workflow_dispatch', path: '.github/workflows/release.yml' },
  4: { event: 'workflow_dispatch', path: '.github/workflows/integration.yml@refs/heads/main' },
  5: { event: 'workflow_dispatch', path: '.github/workflows/other.yml' },
};

/** GitHub, as far as this is asked: the artifacts of one name, and one run. */
function github(artifacts) {
  const asked = [];
  const get = async (url, token) => {
    asked.push([url, token]);
    const run = /\/runs\/(\d+)$/.exec(url);
    return run ? RUNS[run[1]] : { artifacts };
  };
  return { get, asked };
}

test('the newest results of a release or of the Integration suite are taken', async () => {
  const { findState } = await import('../testing/stryker/find-state.mts');
  const { get, asked } = github([artifact(3, '2026-01-01T00:00:00Z'), artifact(4, '2026-01-02T00:00:00Z')]);
  assert.equal(await findState(ASKED, get), 4);
  assert.deepEqual(asked, [
    ['https://api.example/repos/acme/widgets/actions/artifacts?name=stryker-incremental&per_page=100', 't'],
    ['https://api.example/repos/acme/widgets/actions/runs/4', 't'],
  ]);
});

test('results of a fork, of a pull request, of another workflow or expired ones are left', async () => {
  const { findState } = await import('../testing/stryker/find-state.mts');
  const fork = artifact(4, '2026-01-09T00:00:00Z', { workflow_run: { id: 4, repository_id: 1, head_repository_id: 2 } });
  const expired = artifact(4, '2026-01-08T00:00:00Z', { expired: true });
  const left = [fork, expired, artifact(2, '2026-01-07T00:00:00Z'), artifact(5, '2026-01-06T00:00:00Z')];
  assert.equal(await findState(ASKED, github([...left, artifact(3, '2026-01-01T00:00:00Z')]).get), 3);
  assert.equal(await findState(ASKED, github(left).get), null);
  assert.equal(await findState(ASKED, async () => ({})), null);
});

test('the run it finds is written for the steps of the job after it', async (t) => {
  const { main } = await import('../testing/stryker/find-state.mts');
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'ax-state-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const output = path.join(folder, 'output');
  fs.writeFileSync(output, '');
  const said = t.mock.method(console, 'log', () => {});
  const env = { GITHUB_REPOSITORY: 'acme/widgets', GITHUB_TOKEN: 't', STATE_NAME: 'stryker-incremental', GITHUB_OUTPUT: output };
  await main(env, github([]).get);
  assert.equal(fs.readFileSync(output, 'utf8'), '');
  const found = github([artifact(3, '2026-01-01T00:00:00Z')]);
  await main(env, found.get);
  assert.equal(fs.readFileSync(output, 'utf8'), 'run-id=3\n');
  assert.ok(found.asked[0][0].startsWith('https://api.github.com/repos/acme/widgets/'));
  assert.equal(said.mock.callCount(), 2);
});

test('an answer that is not a success is an error', async (t) => {
  const { getJson } = await import('../testing/stryker/find-state.mts');
  const answers = [new Response('{"a":1}'), new Response('no', { status: 403 })];
  t.mock.method(globalThis, 'fetch', async () => answers.shift());
  assert.deepEqual(await getJson('https://api.example/x', 't'), { a: 1 });
  await assert.rejects(getJson('https://api.example/x', 't'), /HTTP 403/);
});

test('the action stops Stryker with the job, and both workflows let it read the earlier runs', () => {
  const read = (file) => fs.readFileSync(path.join(ROOT, '.github', file), 'utf8');
  // With `exec`, the signal of a job that is stopped reaches Stryker, which then keeps what it has tested.
  assert.match(read('actions/mutation/action.yml'), /run: exec nice -n "\$NICE" node_modules\/\.bin\/stryker run "\$CONFIG" \$ARGS/);
  for (const workflow of ['workflows/release.yml', 'workflows/integration.yml']) {
    const jobs = read(workflow).split(/^ {2}(?=[a-z-]+:$)/m);
    const mutation = jobs.filter((job) => /^mutation(-shared)?:/.test(job));
    assert.equal(mutation.length, 2, workflow);
    for (const job of mutation) assert.match(job, /actions: read/, workflow);
  }
});
