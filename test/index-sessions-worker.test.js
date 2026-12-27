// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The index-sessions worker driven directly (session-indexer.ts starts it in the app): the folders it indexes with their
// progress, the titles of one CLI it refreshes, a request it cannot read, and a start outside a worker thread. db.js
// opens its database under Electron's ABI at load, so the checks run in a process of Electron's, as session-indexer.test.js.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

test('the indexing worker reports progress once in a quarter of a second, refreshes titles, and answers a bad request with an error', () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-index-direct-'));
  try {
    const result = spawnSync(
      require('electron'),
      [
        '-e',
        `
      const assert = require('node:assert/strict');
      const fs = require('fs');
      const path = require('path');
      const { Worker } = require('worker_threads');
      const appPaths = require(${JSON.stringify(srcPaths.file('src/main/app-paths'))});
      const root = path.join(process.env.AXIBOARD_DATA_DIR, 'projects');
      for (const name of ['one', 'two', 'three']) {
        fs.mkdirSync(path.join(root, name), { recursive: true });
        const line = JSON.stringify({ type: 'user', cwd: '/test/' + name, message: { role: 'user', content: 'hello ' + name } }) + '\\n';
        fs.writeFileSync(path.join(root, name, name + '.jsonl'), line);
      }
      const worker = new Worker(appPaths.worker('index-sessions'), { workerData: { projectsDir: root } });
      // The messages a worker posts for one request, up to its done.
      const askOf = (target, request) => new Promise((resolve, reject) => {
        const seen = [];
        const onMessage = (message) => {
          seen.push(message);
          if (message.type !== 'done') return;
          target.off('message', onMessage);
          resolve(seen);
        };
        target.on('message', onMessage);
        target.once('error', reject);
        target.postMessage(request);
      });
      const ask = (request) => askOf(worker, request);
      // A worker that is only waiting for a request does not keep this process alive.
      const keepAlive = setInterval(() => {}, 1000);
      (async () => {
        const indexed = await ask({ folders: ['one', 'two', 'three'], force: true, pauseMs: 1 });
        const progress = indexed.filter(m => m.type === 'progress');
        assert.equal(progress.length, 1, 'the later folders came within a quarter of a second of the first');
        assert.equal(progress[0].text, 'Indexing folders (1/3)…');
        const done = indexed.at(-1);
        assert.equal(done.error, undefined);
        assert.equal(done.count, 3);
        assert.equal(done.changed, true);

        const titles = await ask({ harnessId: 'claude' });
        assert.equal(titles.length, 1);
        assert.equal(titles[0].count, 0);
        assert.equal(typeof titles[0].changed, 'boolean');
        assert.equal(titles[0].error, undefined);

        const failed = await ask(null);
        assert.equal(failed.length, 1);
        assert.equal(failed[0].type, 'done');
        assert.match(failed[0].error, /TypeError/);

        // An error with no stack to show is told by its message.
        const noStack = path.join(process.env.AXIBOARD_DATA_DIR, 'no-stack.cjs');
        fs.writeFileSync(noStack, "Error.prepareStackTrace = () => '';");
        const bare = new Worker(appPaths.worker('index-sessions'), { workerData: { projectsDir: root }, execArgv: ['--require', noStack] });
        const bareFailed = await askOf(bare, null);
        assert.equal(bareFailed.length, 1);
        assert.match(bareFailed[0].error, /^Cannot read properties of null/);
        assert.doesNotMatch(bareFailed[0].error, /\\n\\s+at /);
        await bare.terminate();

        assert.throws(() => require(appPaths.worker('index-sessions')), /index-sessions must run in a worker thread/);
        await worker.terminate();
        clearInterval(keepAlive);
        console.log('ALL ASSERTIONS RAN');
      })().catch(err => { console.error(err); process.exit(1); });
    `,
      ],
      { cwd: path.join(__dirname, '..'), env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', AXIBOARD_DATA_DIR: dataDir }, encoding: 'utf8', timeout: 60000 },
    );
    assert.equal(result.status, 0, result.stderr || result.error?.message);
    assert.match(result.stdout, /ALL ASSERTIONS RAN/);
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('the indexing worker says it is alive while it waits, so that the indexer can tell a hung one from a busy one', () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-index-alive-'));
  try {
    const result = spawnSync(
      require('electron'),
      [
        '-e',
        `
      const assert = require('node:assert/strict');
      const path = require('path');
      const { Worker } = require('worker_threads');
      const appPaths = require(${JSON.stringify(srcPaths.file('src/main/app-paths'))});
      const root = path.join(process.env.AXIBOARD_DATA_DIR, 'projects');
      const worker = new Worker(appPaths.worker('index-sessions'), { workerData: { projectsDir: root, heartbeatMs: 10 } });
      const fail = (err) => { console.error(err); process.exit(1); };
      worker.once('error', fail);
      // The second starts once the first has spoken: two at once would both create the new database, which the app never does.
      worker.once('message', (first) => {
        assert.deepEqual(first, { type: 'alive' });
        const seen = [];
        const quiet = new Worker(appPaths.worker('index-sessions'), { workerData: { projectsDir: root } });
        quiet.on('message', (message) => seen.push(message));
        quiet.once('error', fail);
        quiet.once('online', () => worker.once('message', async (message) => {
          assert.deepEqual(message, { type: 'alive' });
          assert.deepEqual(seen, [], 'one with the usual interval has said nothing yet');
          await Promise.all([worker.terminate(), quiet.terminate()]);
          console.log('ALL ASSERTIONS RAN');
        }));
      });
    `,
      ],
      { cwd: path.join(__dirname, '..'), env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', AXIBOARD_DATA_DIR: dataDir }, encoding: 'utf8', timeout: 60000 },
    );
    assert.equal(result.status, 0, result.stderr || result.error?.message);
    assert.match(result.stdout, /ALL ASSERTIONS RAN/);
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
