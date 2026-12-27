// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Characterization of the scan-projects worker (session-cache's
// populateCacheViaWorker): what it posts for a projects folder, as it does
// today, so the move to TypeScript keeps the same messages.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Worker } = require('worker_threads');
const { spawnSync } = require('child_process');

const appPaths = require(srcPaths.file('src/main/app-paths'));

function runWorker(projectsDir, execArgv) {
  return new Promise((resolve, reject) => {
    const messages = [];
    const worker = new Worker(appPaths.worker('scan-projects'), { workerData: { projectsDir }, execArgv });
    worker.on('message', (msg) => {
      messages.push(msg);
      if (msg.type !== 'progress') {
        void worker.terminate();
        resolve(messages);
      }
    });
    worker.on('error', reject);
  });
}

function writeSession(folderPath, cwd, sessionId) {
  fs.mkdirSync(folderPath, { recursive: true });
  const line = JSON.stringify({ type: 'user', cwd, sessionId, timestamp: '2026-01-02T03:04:05.000Z', message: { role: 'user', content: 'hello there' } });
  fs.writeFileSync(path.join(folderPath, sessionId + '.jsonl'), line + '\n', 'utf8');
}

test('the scan-projects worker posts progress, then every folder with a project and its sessions', async () => {
  const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-scan-worker-'));
  try {
    writeSession(path.join(projectsDir, '-tmp-alpha'), '/tmp/alpha', 'sess-a');
    fs.writeFileSync(path.join(projectsDir, '-tmp-alpha', 'notes.txt'), 'not a transcript');
    fs.mkdirSync(path.join(projectsDir, '.git'));
    fs.mkdirSync(path.join(projectsDir, 'empty-folder'));
    fs.writeFileSync(path.join(projectsDir, 'stray.jsonl'), '{}\n');

    const messages = await runWorker(projectsDir);
    const progress = messages.filter((m) => m.type === 'progress').map((m) => m.text);
    assert.deepEqual(progress, ['Scanning projects (1/2)…', 'Scanning projects (2/2)…']);

    const last = messages[messages.length - 1];
    assert.equal(last.ok, true);
    assert.equal(last.results.length, 1, 'a folder whose project cannot be found is left out');
    const [alpha] = last.results;
    assert.equal(alpha.folder, '-tmp-alpha');
    assert.equal(alpha.projectPath, '/tmp/alpha');
    assert.equal(typeof alpha.indexMtimeMs, 'number', 'the folder index stamp (its mtime)');
    assert.equal(alpha.sessions.length, 1);
    assert.equal(alpha.sessions[0].sessionId, 'sess-a');
    assert.equal(alpha.sessions[0].folder, '-tmp-alpha');
    assert.equal(alpha.sessions[0].projectPath, '/tmp/alpha');
  } finally {
    fs.rmSync(projectsDir, { recursive: true, force: true });
  }
});

test('the scan-projects worker reports a projects folder it cannot read', async () => {
  const missing = path.join(os.tmpdir(), `axiboard-scan-missing-${process.pid}`);
  const messages = await runWorker(missing);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].ok, false);
  assert.match(messages[0].error, /ENOENT/);
});

test('the scan-projects worker leaves out a folder that goes away while it is read, and scans the others', async () => {
  const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-scan-worker-'));
  try {
    writeSession(path.join(projectsDir, '-tmp-alpha'), '/tmp/alpha', 'sess-a');
    writeSession(path.join(projectsDir, '-tmp-gone'), '/tmp/gone', 'sess-g');
    // Its project is read from a listing with file types; the plain listing of its sessions fails, as when the folder was removed after that.
    const preload = path.join(projectsDir, 'vanish.cjs');
    fs.writeFileSync(
      preload,
      `
const fs = require('fs');
const list = fs.readdirSync;
fs.readdirSync = (dir, ...rest) => {
  if (String(dir).endsWith('-tmp-gone') && !rest[0]?.withFileTypes) throw Object.assign(new Error('ENOENT: gone'), { code: 'ENOENT' });
  return list.call(fs, dir, ...rest);
};
`,
    );
    const messages = await runWorker(projectsDir, ['--require', preload]);
    const last = messages[messages.length - 1];
    assert.equal(last.ok, true);
    const gone = last.results.find((r) => r.folder === '-tmp-gone');
    assert.deepEqual(gone && gone.sessions, [], 'its project is known, its sessions are not');
    assert.deepEqual(
      last.results.find((r) => r.folder === '-tmp-alpha').sessions.map((x) => x.sessionId),
      ['sess-a'],
    );
  } finally {
    fs.rmSync(projectsDir, { recursive: true, force: true });
  }
});

test('the scan-projects script run outside a worker thread says so and stops', () => {
  const run = spawnSync(process.execPath, [appPaths.worker('scan-projects')], { encoding: 'utf8' });
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /scan-projects must run in a worker thread/);
});
