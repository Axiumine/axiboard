// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { installProjectList } = require('../testing/project-list-vm');

const { pickerStartFolder, LAST_ADDED_FOLDER_KEY } = require(srcPaths.file('folder-picker'));

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ax-picker-'));
test.after(() => fs.rmSync(root, { recursive: true, force: true }));
const repo = path.join(root, 'code', 'api');
const other = path.join(root, 'docs', 'site');
for (const dir of [repo, other]) fs.mkdirSync(dir, { recursive: true });

test('the folder added last is kept under a settings key of its own', () => {
  assert.equal(LAST_ADDED_FOLDER_KEY, 'lastAddedFolder');
});

test('the picker starts in the parent of the first folder given', () => {
  assert.equal(pickerStartFolder([repo, other]), path.join(root, 'code'));
  assert.equal(pickerStartFolder([`${repo}${path.sep}`]), path.join(root, 'code'));
});

test('a folder that is gone still starts the picker beside it', () => {
  assert.equal(pickerStartFolder([path.join(root, 'code', 'removed')]), path.join(root, 'code'));
});

test('a folder with no parent on disk gives way to the next one', () => {
  assert.equal(pickerStartFolder([path.join(root, 'nowhere', 'api'), other]), path.join(root, 'docs'));
});

test('with no usable folder the system chooses', () => {
  assert.equal(pickerStartFolder([undefined, null, '', 'relative/dir', 7]), undefined);
});

test('Attach opens the picker after the folder attached last, a worktree after its repository', async () => {
  const asked = [];
  const context = vm.createContext({
    window: {
      api: {
        browseFolders: async (last) => {
          asked.push(last);
          return null;
        },
      },
    },
  });
  installProjectList(context);
  await context.attachFolderAsk({ folders: [] });
  await context.attachFolderAsk({ folders: [{ path: '/code/web' }, { path: '/code/api' }] });
  await context.attachFolderAsk({ folders: [{ path: '/p/repos/api', mode: 'worktree', sourcePath: '/src/api' }] });
  assert.deepEqual(asked, [null, '/code/api', '/src/api']);
});

/** A page whose picker answers `picked`; `repos` are the folders git knows. Records each attach. */
function attachPage(picked, repos = []) {
  const attached = [];
  const context = vm.createContext({
    window: {
      api: {
        browseFolders: async () => picked,
        getFolderGitStatus: async (folder) => ({ git: repos.includes(folder), branch: 'main' }),
      },
    },
  });
  installProjectList(context);
  context.attachFolderFlow = async (_project, mode, folder) => {
    attached.push([folder, mode]);
  };
  return { context, attached };
}

test('Attach takes every folder picked, in order', async () => {
  const { context, attached } = attachPage(['/code/web', '/code/api', '/code/docs']);
  await context.attachFolderAsk({ folders: [] });
  assert.deepEqual(attached, [
    ['/code/web', 'in-place'],
    ['/code/api', 'in-place'],
    ['/code/docs', 'in-place'],
  ]);
});

test('the folder picker lets several folders be selected, and the single one still gives a path', async () => {
  const handlers = {};
  const shown = [];
  let answer = { canceled: false, filePaths: [repo, other] };
  require(srcPaths.file('src/main/ipc/projects.ts')).register(
    {
      handle: (channel, fn) => {
        handlers[channel] = fn;
      },
    },
    {
      BrowserWindow: { fromWebContents: () => null },
      mainWindow: null,
      LAST_ADDED_FOLDER_KEY: 'k',
      getSetting: () => null,
      pickerStartFolder,
      dialog: {
        showOpenDialog: async (_window, options) => {
          shown.push(options.properties);
          return answer;
        },
      },
      guarded: (fn) => fn,
      trustingNewFolders: (fn) => fn,
    },
  );
  assert.deepEqual(await handlers['browse-folders']({}, null), [repo, other]);
  assert.equal(await handlers['browse-folder']({}, null), repo);
  assert.deepEqual(
    shown.map((properties) => properties.includes('multiSelections')),
    [true, false],
  );
  answer = { canceled: true, filePaths: [] };
  assert.equal(await handlers['browse-folders']({}, null), null);
});
