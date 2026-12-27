// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The read-transcripts worker (session-cache's readInBackground): one message per planned folder, the sessions it
// read or why it could not, then done; and a start outside a worker thread.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Worker } = require('worker_threads');

const appPaths = require(srcPaths.file('src/main/app-paths'));

/** Every message the worker posts for `plans`, up to its done. */
function run(plans) {
  return new Promise((resolve, reject) => {
    const messages = [];
    const worker = new Worker(appPaths.worker('read-transcripts'), { workerData: { plans } });
    worker.on('message', (message) => {
      messages.push(message);
      if (message.type === 'done') {
        void worker.terminate();
        resolve(messages);
      }
    });
    worker.once('error', reject);
  });
}

function writeSession(folder, sessionId) {
  const line = JSON.stringify({ type: 'user', cwd: '/tmp/alpha', sessionId, timestamp: '2026-01-02T03:04:05.000Z', message: { role: 'user', content: 'hello there' } });
  const file = path.join(folder, `${sessionId}.jsonl`);
  fs.writeFileSync(file, `${line}\n`, 'utf8');
  return file;
}

test('every planned folder is reported in order, with the sessions read or why it failed, then done', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-read-worker-'));
  try {
    const folder = path.join(root, '-tmp-alpha');
    fs.mkdirSync(folder);
    const file = writeSession(folder, 'sess-a');
    const gone = path.join(folder, 'gone.jsonl');
    const messages = await run([
      {
        folder: '-tmp-alpha',
        harnessId: 'claude',
        folderProject: '/tmp/alpha',
        files: [
          { filePath: file, prev: null },
          { filePath: gone, prev: null },
        ],
      },
      { folder: '-tmp-beta', harnessId: 'claude', folderProject: null, files: null },
      { folder: '-tmp-empty', harnessId: 'claude', folderProject: null, files: [] },
    ]);
    assert.deepEqual(
      messages.map((m) => [m.type, m.index]),
      [
        ['folder', 0],
        ['folder', 1],
        ['folder', 2],
        ['done', undefined],
      ],
    );
    assert.deepEqual(
      messages[0].sessions.map((s) => s.sessionId),
      ['sess-a'],
    );
    assert.equal(messages[0].sessions[0].projectPath, '/tmp/alpha');
    assert.equal(messages[0].error, undefined);
    assert.equal(messages[1].sessions, undefined);
    assert.match(messages[1].error, /iterable|null/);
    assert.deepEqual(messages[2].sessions, []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('no plan is just done', async () => {
  assert.deepEqual(await run([]), [{ type: 'done' }]);
});

test('the worker does not start outside a worker thread', () => {
  assert.throws(() => require(appPaths.worker('read-transcripts')), /read-transcripts must run in a worker thread/);
});
