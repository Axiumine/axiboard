// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files a paired device downloads (remote-downloads.ts): written into a folder of their own, read piece by piece by
// the device that asked and by no other, and gone when it is done, silent, disconnected, or asks for another.
const srcPaths = require('../testing/paths');
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { waitUntil } = require('../testing/wait-until');
const gitlab = require('../testing/gitlab-fake');

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ax-phone-downloads-'));
const ROOT = path.join(DATA_DIR, 'phone-downloads');
const REPO = '/code/widgets';
const ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0xff]);

/** Stands in for a module of main that the downloads read when they are asked for. */
function standIn(name, exports) {
  const file = srcPaths.file(name);
  require.cache[file] = { id: file, filename: file, loaded: true, exports, children: [], paths: [] };
}
standIn('src/main/db.ts', { DATA_DIR });
standIn('src/main/projects.ts', {
  requireGitFolder: (projectId, folder) => {
    if (projectId !== 'p1') throw new Error('Not a project');
    return { path: folder };
  },
});

const pr = require(srcPaths.file('src/main/pull-requests.ts'));
const actions = require(srcPaths.file('src/main/actions.ts'));
const { offerHistoryWriter, historyWriter } = require(srcPaths.file('src/main/download-history-writer.ts'));
const { createRemoteApi } = require(srcPaths.file('src/main/remote-api.ts'));
const downloads = require(srcPaths.file('src/main/remote-downloads.ts'));

const api = createRemoteApi({ getHandler: () => null });
const phone = { device: { id: 'phone' } };
const tablet = { device: { id: 'tablet' } };
const ask = async (method, params, client = phone) => (await api.call(method, params, client)).result;
const folders = () => (fs.existsSync(ROOT) ? fs.readdirSync(ROOT) : []);
const gone = () => waitUntil(() => folders().length === 0, { timeout: 5000, interval: 5 });

let answer;
const asked = [];
before(() =>
  pr.init({
    git: { remoteList: async () => [{ name: 'origin', url: 'https://github.com/acme/widgets.git' }], configListIncludes: async () => [] },
    runGh: async (args) => {
      asked.push(args);
      return answer;
    },
  }),
);
beforeEach(() => {
  actions.resetCaches();
  asked.length = 0;
  answer = { code: 0, stderr: '', stdout: ZIP };
});
after(() => {
  gitlab.uninstall();
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
});

const artifact = (client, opts = {}) => ask('prepare-actions-artifact', ['p1', REPO, { artifactId: 7, name: 'build', ...opts }], client);

test('an artifact is written apart, read by the device that asked alone, and gone when it is done', async () => {
  const made = await artifact(phone);
  assert.deepEqual([made.ok, made.name, made.size], [true, 'build.zip', ZIP.length]);
  assert.ok(asked[0].at(-1).endsWith('repos/acme/widgets/actions/artifacts/7/zip'));
  assert.equal(folders().length, 1);

  const piece = await ask('read-download-chunk', [made.download, 0]);
  assert.equal(piece.ok, true);
  assert.deepEqual([...Buffer.from(piece.base64 ?? piece.data, 'base64')], [...ZIP]);
  assert.match((await ask('read-download-chunk', [made.download, 0], tablet)).error, /no longer has this download/);
  assert.match((await ask('read-download-chunk', ['another', 0])).error, /no longer has this download/);

  assert.deepEqual(await ask('discard-download', [made.download], tablet), { ok: true });
  assert.equal(folders().length, 1, 'another device cannot take it away');
  assert.deepEqual(await ask('discard-download', [made.download]), { ok: true });
  assert.ok(await gone());
});

test('a device has one download at a time, and a failed one leaves nothing', async () => {
  const first = await artifact(phone);
  const second = await artifact(phone, { name: undefined });
  assert.equal(second.name, 'artifact.zip');
  assert.ok(await waitUntil(() => folders().length === 1, { timeout: 5000, interval: 5 }));
  assert.match((await ask('read-download-chunk', [first.download, 0])).error, /no longer has this download/);

  answer = { code: 1, stderr: 'gh: Not Found (HTTP 404)', stdout: Buffer.from('') };
  const failed = await artifact(phone);
  assert.equal(failed.ok, false);
  assert.equal(failed.code, 'not-found');
  assert.ok(await gone());
  assert.ok((await api.call('prepare-actions-artifact', ['p2', REPO, { artifactId: 7 }], phone)).error, 'a folder of no project');
});

test('the logs of a job, of a run and of an attempt, each with its name', async () => {
  answer = { code: 0, stderr: '', stdout: 'ok\n' };
  assert.equal((await ask('prepare-actions-log', ['p1', REPO, { remote: 'origin', jobId: 5, name: 'test' }])).name, 'test.txt');
  assert.equal((await ask('prepare-actions-log', ['p1', REPO, { jobId: 5 }])).name, 'job-log.txt');
  answer = { code: 0, stderr: '', stdout: ZIP };
  assert.equal((await ask('prepare-actions-log', ['p1', REPO, { runId: 9, attempt: 2 }])).name, 'logs.zip');
});

test('the log and the artifacts of a GitLab job', async () => {
  gitlab.install((endpoint) => (endpoint === '/jobs/8/trace' || endpoint === '/jobs/8/artifacts' ? { stdout: '', stderr: '', code: 0, data: ZIP } : null));
  assert.equal((await ask('prepare-gitlab-download', ['p1', REPO, { remote: 'origin', jobId: 8, what: 'log' }])).name, 'job-log.log');
  assert.equal((await ask('prepare-gitlab-download', ['p1', REPO, { jobId: 8, what: 'artifacts', name: 'dist' }])).name, 'dist.zip');
});

test('the history is written by the Activity tab, once it is there', async () => {
  const request = { sections: ['prd'] };
  assert.equal(historyWriter(), null);
  assert.match((await ask('prepare-history-download', ['p1', request])).error, /cannot be written now/);
  offerHistoryWriter((projectId, raw, fileFor) => {
    if (projectId !== 'p1') return {};
    const file = fileFor('history.md');
    fs.writeFileSync(file, JSON.stringify(raw));
    return { saved: file };
  });
  const made = await ask('prepare-history-download', ['p1', request]);
  assert.deepEqual([made.ok, made.name], [true, 'history.md']);
  assert.deepEqual(await ask('prepare-history-download', ['p2', request]), { ok: false, error: 'The file could not be written.' });
});

test('a download ends when its device is silent or gone too long, and with the app', async (t) => {
  await artifact(phone);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  // Asked again while the timers are the test's own.
  await artifact(phone);
  downloads.deviceDownloadsGone(tablet);
  downloads.deviceDownloadsGone(phone);
  t.mock.timers.tick(119_000);
  assert.equal(folders().length >= 1, true, 'a short while to come back');
  t.mock.timers.tick(2_000);
  t.mock.timers.reset();
  assert.ok(await gone());

  await artifact(phone);
  downloads.purgeDownloads();
  assert.ok(await gone());
});

test('a device names no path, and only what the views themselves would ask for', async () => {
  for (const [method, params] of [
    ['prepare-actions-artifact', ['p1', REPO, { artifactId: 0 }]],
    ['prepare-actions-artifact', ['p1', REPO, { artifactId: 7, filePath: '/etc/passwd' }]],
    ['prepare-actions-artifact', ['p1', REPO, { artifactId: 7, remote: '--upload-pack=x' }]],
    ['prepare-actions-log', ['p1', 'relative', { jobId: 1 }]],
    ['prepare-gitlab-download', ['p1', REPO, { jobId: 1, what: 'trace' }]],
    ['prepare-history-download', ['p1', { sections: 'prd' }]],
    ['read-download-chunk', ['x', -1]],
  ])
    assert.match((await api.call(method, params, phone)).error, /Wrong parameter/, `${method} ${JSON.stringify(params)}`);
});
