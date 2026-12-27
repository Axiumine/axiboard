// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A Markdown file opened with Axiboard from the system (Finder's Open With,
// Explorer, a file manager): the paths from the command line or macOS's
// open-file, the history of the Files tab, and the file window.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { filesFromArgv, createOpenWith } = require(srcPaths.file('src/main/app/open-with'));
const openedFiles = require(srcPaths.file('src/main/opened-files'));

test('filesFromArgv skips the executable, the app path in development and switches', () => {
  assert.deepEqual(filesFromArgv(['/x/Electron', '.', '--inspect=9229', '/docs/a.md'], { defaultApp: true, cwd: '/w' }), ['/docs/a.md']);
});

test("filesFromArgv keeps a packaged app's first argument and resolves it", () => {
  assert.deepEqual(filesFromArgv(['/x/Axiboard', 'notes.md'], { defaultApp: false, cwd: '/w' }), ['/w/notes.md']);
  assert.deepEqual(filesFromArgv(['/x/Axiboard'], { defaultApp: false, cwd: '/w' }), []);
});

test('filesFromArgv turns file URLs into paths', () => {
  assert.deepEqual(filesFromArgv(['/x/Axiboard', 'file:///docs/my%20notes%20%C3%A8.md'], { defaultApp: false, cwd: '/w' }), ['/docs/my notes è.md']);
});

test('filesFromArgv leaves out a file URL that is not a local file, and keeps the other arguments', () => {
  assert.deepEqual(filesFromArgv(['/x/Axiboard', 'file:///a%2Fb.md', 'notes.md'], { defaultApp: false, cwd: '/w' }), ['/w/notes.md']);
});

/** What was handed over is opened: the fakes answer at once, and every promise settles before this does. */
const opened = () => new Promise((resolve) => setImmediate(resolve));

/** An open-with over fakes: every file exists unless named in `missing`. */
function setup({ missing = [] } = {}) {
  const calls = { windows: [], saved: [], emitted: [], warned: [], told: [] };
  let state = openedFiles.normalizeOpenedFiles(null);
  const deps = {
    openedFiles: {
      checkDroppedPaths: async (paths) => ({
        files: paths.filter((p) => !missing.includes(p)),
        rejected: paths.filter((p) => missing.includes(p)).map((filePath) => ({ filePath, reason: 'missing' })),
      }),
      addOpened: openedFiles.addOpened,
    },
    readOpenedFilesState: () => state,
    saveOpenedFilesState: (next, options) => {
      state = next;
      calls.saved.push({ state: next, options });
    },
    openFileWindow: (filePath, options) => {
      calls.windows.push([filePath, options]);
      return true;
    },
    emit: (channel) => calls.emitted.push(channel),
    log: { warn: (...args) => calls.warned.push(args) },
    dialog: { showMessageBox: async (...args) => calls.told.push(args) },
    mainWindow: null,
  };
  return { openWith: createOpenWith(() => deps), calls, deps };
}

test('paths opened before ready wait, then open in order', async () => {
  const { openWith, calls } = setup();
  openWith.open(['/a.md']);
  await opened();
  openWith.open(['/b.md']);
  await opened();
  assert.deepEqual(calls.windows, []);
  openWith.ready();
  await opened();
  assert.deepEqual(calls.windows, [
    ['/a.md', { reuse: true }],
    ['/b.md', { reuse: true }],
  ]);
});

test('an opened path is added to the history, saved with reindex and announced', async () => {
  const { openWith, calls } = setup();
  openWith.ready();
  openWith.open(['/a.md']);
  await opened();
  assert.equal(calls.saved.length, 1);
  assert.equal(calls.saved[0].state.opened[0].filePath, '/a.md');
  assert.deepEqual(calls.saved[0].options, { reindex: true });
  assert.deepEqual(calls.emitted, ['opened-files-changed']);
});

test('a path that does not exist opens nothing', async () => {
  const { openWith, calls } = setup({ missing: ['/gone.md'] });
  openWith.ready();
  openWith.open(['/gone.md']);
  await opened();
  assert.deepEqual(calls.windows, []);
  assert.deepEqual(calls.saved, []);
  assert.deepEqual(calls.emitted, []);
  assert.equal(calls.warned.length, 1);
});

test('nothing to open does nothing', async () => {
  const { openWith, calls } = setup();
  openWith.ready();
  openWith.open([]);
  await opened();
  assert.deepEqual(calls, { windows: [], saved: [], emitted: [], warned: [], told: [] });
});

test('a failure while opening is logged, not thrown at what handed the file over', async () => {
  const warned = [];
  const openWith = createOpenWith(() => ({
    openedFiles: {
      checkDroppedPaths: async () => {
        throw new Error('no settings');
      },
    },
    log: { warn: (...args) => warned.push(args) },
  }));
  openWith.ready();
  openWith.open(['/a.md']);
  await opened();
  assert.deepEqual(warned, [['[open-with] no settings']]);
});

test('what cannot be opened is told to the user, in the main window while there is one', async () => {
  const { openWith, calls, deps } = setup({ missing: ['/gone.md', '/too.md'] });
  openWith.ready();
  openWith.open(['/gone.md']);
  await opened();
  deps.mainWindow = { isDestroyed: () => false };
  openWith.open(['/gone.md', '/too.md', '/a.md']);
  await opened();
  deps.mainWindow = { isDestroyed: () => true };
  openWith.open(['/too.md']);
  await opened();
  assert.deepEqual(calls.told, [
    [{ type: 'warning', message: 'This item could not be opened', detail: '/gone.md\nmissing' }],
    [{ isDestroyed: calls.told[1][0].isDestroyed }, { type: 'warning', message: 'These items could not be opened', detail: '/gone.md\nmissing\n\n/too.md\nmissing' }],
    [{ type: 'warning', message: 'This item could not be opened', detail: '/too.md\nmissing' }],
  ]);
  assert.equal(calls.windows.length, 1);
});
