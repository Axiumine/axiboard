// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// ipc/project-files.ts and ipc/lsp.ts: what each handler asks its dependencies and what it answers.
const srcPaths = require('../testing/paths');
const { fakeIpc, wrappers, recorder } = require('../testing/fake-ipc');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const projectFiles = require(srcPaths.file('ipc/project-files'));
const lsp = require(srcPaths.file('ipc/lsp'));

const PROJECT_METHODS = [
  'listEnvFiles',
  'defaultEnvSelection',
  'saveBrief',
  'createProjectFile',
  'envFilesState',
  'createEnvFile',
  'excludeEnvFile',
  'addProjectFiles',
  'listRecentProjectFiles',
  'readProjectPlan',
  'adoptPlan',
  'listTemplates',
  'applyPlanOps',
  'exportPlanFiles',
  'retryPlanMigration',
  'setPlanItem',
  'appendPlanItem',
  'editPlanItem',
];

function projectFilesWorld({ backup = { ok: true, dir: '/backup' }, openError = '' } = {}) {
  const calls = [];
  const ipc = fakeIpc();
  const opened = [];
  projectFiles.register(ipc.ipcMain, wrappers, () => ({
    projects: {
      ...recorder(PROJECT_METHODS, calls),
      planBackupFolder: (id) => {
        calls.push(['planBackupFolder', [id]]);
        return backup;
      },
    },
    emit() {},
    openPath: async (dir) => {
      opened.push(dir);
      return openError;
    },
  }));
  return { ipc, calls, opened };
}

// [channel, arguments given, method called, arguments it gets]
const PROJECT_CASES = [
  ['save-project-brief', [1, 'text', { file: 'CLAUDE.md', version: 'v' }], 'saveBrief', [1, 'text', { file: 'CLAUDE.md', version: 'v' }]],
  ['create-project-file', [1, 'a.md', 'text'], 'createProjectFile', [1, 'a.md', 'text']],
  ['project-env-files', [1], 'envFilesState', [1]],
  ['create-project-env-file', [1, '/f'], 'createEnvFile', [1, '/f']],
  ['exclude-project-env-file', [1, '/f'], 'excludeEnvFile', [1, '/f']],
  ['add-project-files', [1, ['/a']], 'addProjectFiles', [1, ['/a']]],
  ['list-recent-project-files', [1], 'listRecentProjectFiles', [1]],
  ['get-project-plan', [1, { x: 1 }], 'readProjectPlan', [1, { x: 1 }]],
  ['get-project-plan', [1], 'readProjectPlan', [1, {}]],
  ['set-plan-item', [1, 'phase', 3, true, 'seen'], 'setPlanItem', [1, { kind: 'phase', lineNo: 3, expected: 'seen' }, true]],
  ['append-plan-item', [1, 'todo', 'text'], 'appendPlanItem', [1, 'todo', 'text']],
  ['edit-plan-item', [1, 'todo', 3, 'text', 'seen'], 'editPlanItem', [1, { kind: 'todo', lineNo: 3, expected: 'seen' }, 'text']],
  ['adopt-plan', [1, 'p.md', { x: 1 }], 'adoptPlan', [1, 'p.md', { x: 1 }]],
  ['adopt-plan', [1, 'p.md'], 'adoptPlan', [1, 'p.md', {}]],
  ['apply-plan-ops', [1, [{ op: 'x' }]], 'applyPlanOps', [1, [{ op: 'x' }]]],
  ['export-plan-files', [1], 'exportPlanFiles', [1]],
  ['retry-plan-migration', [1], 'retryPlanMigration', [1]],
  ['list-templates', [], 'listTemplates', []],
];

for (const [channel, args, method, expected] of PROJECT_CASES) {
  test(`${channel}(${JSON.stringify(args)}) calls projects.${method}`, async () => {
    const { ipc, calls } = projectFilesWorld();
    assert.deepEqual(await ipc.invoke(channel, ...args), { from: method });
    assert.deepEqual(calls, [[method, expected]]);
  });
}

test('list-env-files answers the .env files and the default selection of the folder, named as a string', async () => {
  const { ipc, calls } = projectFilesWorld();
  assert.deepEqual(await ipc.invoke('list-env-files', '/repo'), { ok: true, files: { from: 'listEnvFiles' }, defaults: { from: 'defaultEnvSelection' } });
  await ipc.invoke('list-env-files');
  assert.deepEqual(calls, [
    ['listEnvFiles', ['/repo']],
    ['defaultEnvSelection', ['/repo']],
    ['listEnvFiles', ['']],
    ['defaultEnvSelection', ['']],
  ]);
});

test('the plan backup opens in the file manager, and every way that fails answers the reason', async () => {
  const ok = projectFilesWorld();
  assert.deepEqual(await ok.ipc.invoke('open-plan-backup', 1), { ok: true, dir: '/backup' });
  assert.deepEqual(ok.opened, ['/backup']);
  const none = projectFilesWorld({ backup: { ok: false } });
  assert.deepEqual(await none.ipc.invoke('open-plan-backup', 1), { error: 'This project has no backup of its plan files.' });
  const named = projectFilesWorld({ backup: { ok: false, error: 'moved' } });
  assert.deepEqual(await named.ipc.invoke('open-plan-backup', 1), { error: 'moved' });
  const noDir = projectFilesWorld({ backup: { ok: true } });
  assert.deepEqual(await noDir.ipc.invoke('open-plan-backup', 1), { error: 'This project has no backup of its plan files.' });
  const refused = projectFilesWorld({ openError: 'no file manager' });
  assert.deepEqual(await refused.ipc.invoke('open-plan-backup', 1), { error: 'no file manager' });
  assert.deepEqual([none.opened, named.opened, noDir.opened], [[], [], []]);
});

function lspWorld({ patchResult = { ok: true }, senderWindow = null, dialogResponse = 0, serversOn = true, openFails = false, mainDestroyed = false } = {}) {
  const calls = [];
  const errors = [];
  const ipc = fakeIpc();
  const messages = [];
  const win = senderWindow ? { isDestroyed: () => senderWindow.destroyed, id: 'sender-window' } : null;
  lsp.register(ipc.ipcMain, wrappers, () => ({
    lspManager: {
      open: async (request) => {
        calls.push(['open', request]);
        if (openFails) throw new Error('no server');
        return { sessionId: 's1' };
      },
      fromClient: (...args) => {
        calls.push(['fromClient', args]);
        return 'sent';
      },
      close: async (...args) => {
        calls.push(['close', args]);
      },
      restart: (...args) => {
        calls.push(['restart', args]);
        return 'restarted';
      },
    },
    lspProjects: {
      summary: (...args) => {
        calls.push(['summary', args]);
        return { summary: true };
      },
      setEnabled: (...args) => {
        calls.push(['setEnabled', args]);
        return 'set';
      },
      redetect: async (id) => {
        calls.push(['redetect', [id]]);
      },
      folderOf: (file) => `folder of ${file}`,
    },
    watchLspOwner: (sender) => calls.push(['watch', sender.id]),
    languageServersOn: () => serversOn,
    settingsPatcher: {
      patch: async (scope, patch) => {
        calls.push(['patch', scope, patch]);
        return patchResult;
      },
    },
    lspEdits: {
      textsOf: (edits) => new Map(Object.keys(edits).map((file) => [file, `as read before ${messages.length} questions`])),
      writeFileEdits: (edits, options) => {
        calls.push(['write', edits, options.folderOf('/x.ts'), [...options.asRead]]);
        return { ok: true, written: 2 };
      },
    },
    formatter: {
      format: (request) => {
        calls.push(['format', request]);
        return 'formatted';
      },
    },
    findDefinitionInGraph: (context, filePath, word) => {
      calls.push(['definition', context.folderOf(filePath), context.query('p', 'f', 'tool', { a: 1 }), word]);
      return 'found';
    },
    knowledge: {
      query: (...args) => {
        calls.push(['kquery', args]);
        return 'queried';
      },
    },
    BrowserWindow: { fromWebContents: () => win },
    mainWindow: { isDestroyed: () => mainDestroyed, id: 'main-window' },
    dialog: {
      showMessageBox: async (...args) => {
        messages.push(args);
        return { response: dialogResponse };
      },
    },
    log: { error: (...args) => errors.push(args) },
  }));
  return { ipc, calls, errors, messages };
}

test('a file is opened for the window that asked, and a failure is answered as unavailable and logged', async () => {
  const ok = lspWorld();
  assert.deepEqual(await ok.ipc.invoke('lsp-open', '/a.ts'), { sessionId: 's1' });
  assert.deepEqual(ok.calls, [
    ['watch', 1],
    ['open', { ownerId: 1, filePath: '/a.ts' }],
  ]);
  const bad = lspWorld({ openFails: true });
  assert.deepEqual(await bad.ipc.invoke('lsp-open', '/a.ts'), { unavailable: 'error', error: 'no server' });
  assert.equal(bad.errors[0][0], '[lsp] open');
});

test('messages, close and restart go to the window own sessions', async () => {
  const { ipc, calls } = lspWorld();
  assert.equal(ipc.listeners.get('lsp-send')({ sender: { id: 7 } }, 's1', { jsonrpc: '2.0' }), 'sent');
  assert.deepEqual(await ipc.invoke('lsp-close', 's1'), { ok: true });
  assert.equal(ipc.invoke('lsp-restart', 's1'), 'restarted');
  assert.deepEqual(calls, [
    ['fromClient', [7, 's1', { jsonrpc: '2.0' }]],
    ['close', [1, 's1']],
    ['restart', [1, 's1']],
  ]);
});

test('a client with no window says which one it is, and no window is watched for it', async () => {
  const { ipc, calls } = lspWorld();
  const event = { owner: -2 };
  assert.deepEqual(await ipc.handlers.get('lsp-open')(event, '/a.ts'), { sessionId: 's1' });
  ipc.listeners.get('lsp-send')(event, 's1', '{}');
  await ipc.handlers.get('lsp-close')(event, 's1');
  ipc.handlers.get('lsp-restart')(event, 's1');
  assert.deepEqual(calls, [
    ['open', { ownerId: -2, filePath: '/a.ts' }],
    ['fromClient', [-2, 's1', '{}']],
    ['close', [-2, 's1']],
    ['restart', [-2, 's1']],
  ]);
});

test('the project servers are summarised with detection only when language servers are on', async () => {
  const on = lspWorld();
  await on.ipc.invoke('lsp-project-servers', 'p1');
  assert.deepEqual(on.calls, [['summary', ['p1', { detect: true }]]]);
  const off = lspWorld({ serversOn: false });
  await off.ipc.invoke('lsp-project-servers', 'p1');
  assert.deepEqual(off.calls, [['summary', ['p1', { detect: false }]]]);
  assert.equal(off.ipc.invoke('get-language-servers'), false);
});

test('switching language servers writes the global setting and answers the state, or the patcher failure', async () => {
  const ok = lspWorld();
  assert.deepEqual(await ok.ipc.invoke('set-language-servers', 1), { ok: true, on: true });
  assert.deepEqual(await ok.ipc.invoke('set-language-servers', 0), { ok: true, on: false });
  assert.deepEqual(ok.calls, [
    ['patch', 'global', { languageServers: true }],
    ['patch', 'global', { languageServers: false }],
  ]);
  const failed = lspWorld({ patchResult: { ok: false, error: 'read-only' } });
  assert.deepEqual(await failed.ipc.invoke('set-language-servers', true), { ok: false, error: 'read-only' });
});

test('a project server is switched, and a re-detect answers the summary without detection', async () => {
  const { ipc, calls } = lspWorld();
  assert.equal(await ipc.invoke('set-project-lsp-server', 'p1', 'ts', true), 'set');
  assert.deepEqual(await ipc.invoke('lsp-detect', 'p1'), { summary: true });
  assert.deepEqual(calls, [
    ['setEnabled', ['p1', 'ts', true]],
    ['redetect', ['p1']],
    ['summary', ['p1']],
  ]);
});

test('Format Document and Go to Definition delegate; the request defaults to an empty one', async () => {
  const { ipc, calls } = lspWorld();
  assert.equal(await ipc.invoke('editor-format', { text: 'x' }), 'formatted');
  assert.equal(await ipc.invoke('editor-format'), 'formatted');
  assert.equal(await ipc.invoke('editor-find-definition', '/a.ts', 'word'), 'found');
  assert.deepEqual(calls, [
    ['format', { text: 'x' }],
    ['format', {}],
    ['kquery', ['p', 'f', 'tool', { a: 1 }]],
    ['definition', 'folder of /a.ts', 'queried', 'word'],
  ]);
});

test('a rename with no other file is answered without a question', async () => {
  const { ipc, messages } = lspWorld();
  assert.deepEqual(await ipc.invoke('lsp-apply-edits', {}), { ok: true, files: 0 });
  assert.deepEqual(await ipc.invoke('lsp-apply-edits', null), { ok: true, files: 0 });
  assert.deepEqual(messages, []);
});

test('the edits to files that are not open are written after the user agrees, over the window that asked', async () => {
  const { ipc, calls, messages } = lspWorld({ senderWindow: { destroyed: false } });
  const event = { sender: { id: 1 } };
  const answer = await ipc.handlers.get('lsp-apply-edits')(event, { '/a.ts': [], '/b.ts': [] }, { title: 'Move' });
  assert.deepEqual(answer, { ok: true, written: 2 });
  // What the files held before the question goes with the write.
  const asRead = ['/a.ts', '/b.ts'].map((file) => [file, 'as read before 0 questions']);
  assert.deepEqual(calls, [['write', { '/a.ts': [], '/b.ts': [] }, 'folder of /x.ts', asRead]]);
  assert.equal(messages[0][0].id, 'sender-window');
  assert.equal(messages[0][1].message, 'Move also in 2 files that are not open?');
  assert.equal(messages[0][1].detail, '• /a.ts\n• /b.ts\n\nThe files are changed on disk.');
});

test('a single file reads in the singular, ten files list eight and count the rest', async () => {
  const one = lspWorld();
  await one.ipc.invoke('lsp-apply-edits', { '/a.ts': [] });
  assert.equal(one.messages[0][1].message, 'Rename also in 1 file that is not open?');
  const many = lspWorld();
  const edits = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`/f${i}.ts`, []]));
  await many.ipc.invoke('lsp-apply-edits', edits);
  assert.equal(many.messages[0][1].detail.split('\n').slice(0, 9).at(-1), '+ 2 more');
  assert.match(many.messages[0][1].message, /in 10 files that are not open\?$/);
});

test('a destroyed window of the sender gives way to the main window, and no window to a question of its own', async () => {
  const destroyed = lspWorld({ senderWindow: { destroyed: true } });
  await destroyed.ipc.handlers.get('lsp-apply-edits')({ sender: { id: 1 } }, { '/a.ts': [] });
  assert.equal(destroyed.messages[0][0].id, 'main-window');
  const unasked = lspWorld();
  await unasked.ipc.handlers.get('lsp-apply-edits')(null, { '/a.ts': [] });
  assert.equal(unasked.messages[0][0].id, 'main-window');
});

test('Cancel in the question writes nothing', async () => {
  const { ipc, calls } = lspWorld({ dialogResponse: 1 });
  assert.deepEqual(await ipc.invoke('lsp-apply-edits', { '/a.ts': [] }), { cancelled: true });
  assert.deepEqual(calls, []);
});

test('with the main window gone too, the question is asked on its own', async () => {
  const { ipc, messages } = lspWorld({ mainDestroyed: true });
  await ipc.invoke('lsp-apply-edits', { '/a.ts': [] });
  assert.equal(messages[0].length, 1);
  assert.equal(messages[0][0].buttons[0], 'Change Them');
});
