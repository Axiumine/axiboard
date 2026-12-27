// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/ipc/gitlab-pipelines.ts: every channel checks the folder against the project first and passes the remote
// only as a plain name; the two downloads take their destination only from the system's dialog shown in main.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const fake = require('../testing/gitlab-fake');

const ipc = require(srcPaths.file('src/main/ipc/gitlab'));
const pipelinesIpc = require(srcPaths.file('src/main/ipc/gitlab-pipelines'));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gitlab-ipc-'));
after(() => {
  fake.uninstall();
  fs.rmSync(dir, { recursive: true, force: true });
});

function setup({ picked = { canceled: false, filePath: path.join(dir, 'out.log') } } = {}) {
  const handlers = new Map();
  const checked = [];
  const shown = [];
  const dialogs = [];
  const guarded =
    (fn) =>
    async (_event, ...args) =>
      fn(...args);
  const guardedEvent =
    (fn) =>
    async (event, ...args) =>
      fn(event, ...args);
  const projects = {
    requireGitFolder: (id, folderPath) => {
      checked.push([id, folderPath]);
      if (id === 'other') throw new Error('Not a folder of this project');
      return { path: folderPath || '/code/w' };
    },
  };
  const window = { id: 'the window' };
  const deps = {
    projects,
    dialog: {
      showSaveDialog: async (win, options) => {
        dialogs.push([win, options]);
        return picked;
      },
      showOpenDialog: async () => picked,
    },
    BrowserWindow: { fromWebContents: (sender) => (sender === 'known' ? window : null) },
    mainWindow: { id: 'main window' },
    shell: { showItemInFolder: (file) => shown.push(file) },
  };
  ipc.register({ handle: (channel, listener) => handlers.set(channel, listener) }, { guarded, guardedEvent }, () => deps);
  return { handlers, checked, shown, dialogs, window };
}

test("the channels of the view are registered with the tab's, each after the folder check", async () => {
  fake.install((endpoint) => {
    if (endpoint.startsWith('/pipelines?')) return fake.json([]);
    return endpoint === '/jobs/8' ? fake.json({ id: 8, status: 'success' }) : null;
  });
  const { handlers, checked } = setup();
  for (const channel of ['get-gitlab-pipelines', 'get-gitlab-pipeline', 'get-gitlab-job', 'get-gitlab-job-log', 'get-gitlab-ci-file', 'get-gitlab-run-form', 'get-gitlab-pipelines-manage', 'edit-gitlab-pipelines', 'save-gitlab-job-log', 'save-gitlab-job-artifacts']) {
    assert.ok(handlers.has(channel), channel);
    await assert.rejects(handlers.get(channel)({}, 'other', '/elsewhere', {}), /Not a folder of this project/, channel);
  }
  assert.equal(checked.length, 10);
  const list = await handlers.get('get-gitlab-pipelines')({}, 'p1', '/code/w', { remote: 'origin', page: 1 });
  assert.deepEqual([list.ok, list.items], [true, []]);
  assert.equal((await handlers.get('get-gitlab-job')({}, 'p1', '/code/w', { jobId: 8, remote: '--evil' })).job.id, 8, 'a remote that reads as an option is dropped');
  assert.equal((await handlers.get('get-gitlab-pipelines')({}, 'p1', 42, undefined)).ok, true, 'a folder that is not a string is the empty one');
});

test('a log is saved where the system dialog says, of the window that asked, and shown in the file manager', async () => {
  const file = path.join(dir, 'out.log');
  fake.install((endpoint) => (endpoint === '/jobs/8/trace' ? { stdout: '', stderr: '', code: 0, data: Buffer.from('hello\n') } : null));
  const { handlers, shown, dialogs, window } = setup({ picked: { canceled: false, filePath: file } });
  const result = await handlers.get('save-gitlab-job-log')({ sender: 'known' }, 'p1', '/code/w', { jobId: 8, suggestedName: 'build: unit/tests', filePath: '/etc/passwd' });
  assert.deepEqual([result.ok, result.path, fs.readFileSync(file, 'utf8'), shown], [true, file, 'hello\n', [file]]);
  assert.equal(dialogs[0][0], window);
  assert.deepEqual([dialogs[0][1].title, dialogs[0][1].defaultPath, dialogs[0][1].filters], ['Download log', 'build- unit-tests.log', [{ name: 'Text', extensions: ['log', 'txt'] }]]);
  await handlers.get('save-gitlab-job-log')({ sender: 'unknown' }, 'p1', '/code/w', { jobId: 8 });
  assert.equal(dialogs[1][0].id, 'main window');
  assert.equal(dialogs[1][1].defaultPath, 'job-log.log');
});

test('artifacts are saved as a zip; cancelling the dialog does nothing; a save that fails shows nothing', async () => {
  const file = path.join(dir, 'a.zip');
  fake.install((endpoint) => (endpoint === '/jobs/8/artifacts' ? { stdout: '', stderr: '', code: 0, data: Buffer.from([1, 2, 3]) } : null));
  const ok = setup({ picked: { canceled: false, filePath: file } });
  const saved = await ok.handlers.get('save-gitlab-job-artifacts')({ sender: 'known' }, 'p1', '/code/w', { jobId: 8, suggestedName: '' });
  assert.deepEqual([saved.ok, [...fs.readFileSync(file)], ok.dialogs[0][1].defaultPath, ok.dialogs[0][1].filters], [true, [1, 2, 3], 'artifacts.zip', [{ name: 'Zip Archive', extensions: ['zip'] }]]);
  const failed = await ok.handlers.get('save-gitlab-job-artifacts')({ sender: 'known' }, 'p1', '/code/w', { jobId: 9 });
  assert.deepEqual([failed.code, ok.shown.length], ['not-found', 1]);
  const cancelled = setup({ picked: { canceled: true } });
  assert.deepEqual(await cancelled.handlers.get('save-gitlab-job-artifacts')({ sender: 'known' }, 'p1', '/code/w', { jobId: 8 }), { cancelled: true });
  const none = setup({ picked: { canceled: false } });
  assert.deepEqual(await none.handlers.get('save-gitlab-job-log')({ sender: 'known' }, 'p1', '/code/w', { jobId: 8 }), { cancelled: true });
  assert.deepEqual([cancelled.shown, none.shown], [[], []]);
});

test('a file name for a download loses what a file system refuses', () => {
  assert.deepEqual(
    ['a/b:c', '..hidden', '   ', 5, 'x'.repeat(200)].map((name) => pipelinesIpc.fileNameOf(name, 'fallback')),
    ['a-b-c', 'hidden', 'fallback', 'fallback', 'x'.repeat(120)],
  );
});
