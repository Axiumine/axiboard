// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The search-files worker (project-search's searchInWorker): what it posts for a search, a replace, a job that cannot
// run and no job at all.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Worker } = require('worker_threads');

const appPaths = require(srcPaths.file('src/main/app-paths'));

/** The one message the worker posts for `workerData` (none given: the worker has no job). */
function run(workerData) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(appPaths.worker('search-files'), workerData === undefined ? {} : { workerData });
    worker.once('message', (message) => { void worker.terminate(); resolve(message); });
    worker.once('error', reject);
  });
}

function withFolder(body) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-search-worker-'));
  return Promise.resolve(body(root)).finally(() => { fs.rmSync(root, { recursive: true, force: true }); });
}

test('a search job answers the files and matches under the root', () => withFolder(async (root) => {
  fs.writeFileSync(path.join(root, 'a.txt'), 'one needle here\nnothing\n');
  fs.writeFileSync(path.join(root, 'b.txt'), 'no match\n');
  const result = await run({ type: 'search', root, options: { query: 'needle' } });
  assert.equal(result.ok, true);
  assert.deepEqual(result.files.map((file) => file.path), ['a.txt']);
  assert.equal(result.files[0].matches[0].line, 1);
}));

test('a search past its deadline stops and says so', () => withFolder(async (root) => {
  fs.writeFileSync(path.join(root, 'a.txt'), 'needle\n');
  const result = await run({ type: 'search', root, options: { query: 'needle' }, deadline: 1 });
  assert.equal(result.ok, true);
  assert.equal(result.timedOut, true);
}));

test('a replace job changes the files it is given', () => withFolder(async (root) => {
  fs.writeFileSync(path.join(root, 'a.txt'), 'one needle here\n');
  const options = { query: 'needle', replace: 'thread', files: [{ path: 'a.txt' }] };
  const result = await run({ type: 'replace', root, options });
  assert.equal(result.ok, true);
  assert.equal(fs.readFileSync(path.join(root, 'a.txt'), 'utf8'), 'one thread here\n');
}));

test('a job the search cannot run comes back as an error', async () => {
  for (const type of ['search', 'replace']) {
    const bad = await run({ type, root: os.tmpdir(), options: null });
    assert.equal(bad.ok, false, type);
    assert.match(bad.error, /null/, type);
  }
});

test('no job at all comes back as an error, not as a hung worker', async () => {
  const none = await run(undefined);
  assert.equal(none.ok, false);
  assert.equal(typeof none.error, 'string');
});
