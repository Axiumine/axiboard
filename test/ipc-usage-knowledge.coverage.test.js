// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// ipc/process-usage.ts and ipc/knowledge.ts: what each handler asks its dependencies and what it answers.
const srcPaths = require('../testing/paths');
const { fakeIpc, recorder } = require('../testing/fake-ipc');
const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const processUsage = require(srcPaths.file('ipc/process-usage'));
const knowledge = require(srcPaths.file('ipc/knowledge'));

test('one measurement serves the requests that arrive while it runs and for 1.5 s after it', async () => {
  mock.timers.enable({ apis: ['Date'], now: 10_000 });
  try {
    const ipc = fakeIpc();
    let measured = 0;
    let finish;
    processUsage.register(ipc.ipcMain, () => ({
      measureProcessUsage: () => {
        measured += 1;
        return new Promise((resolve) => {
          finish = () => resolve(`usage ${measured}`);
        });
      },
      diskUsage: {},
    }));
    const first = ipc.invoke('get-process-usage');
    assert.equal(ipc.invoke('get-process-usage'), first, 'pending: the same promise');
    finish();
    assert.equal(await first, 'usage 1');
    mock.timers.setTime(11_000);
    assert.equal(ipc.invoke('get-process-usage'), first, 'settled 1 s ago: still the same');
    assert.equal(measured, 1);
    mock.timers.setTime(11_600);
    const second = ipc.invoke('get-process-usage');
    assert.notEqual(second, first);
    finish();
    assert.equal(await second, 'usage 2');
  } finally {
    mock.timers.reset();
  }
});

test('the disk numbers are forced only by a literal true, and a folder opens to as many entries as asked', () => {
  const ipc = fakeIpc();
  const calls = [];
  processUsage.register(ipc.ipcMain, () => ({
    measureProcessUsage: () => Promise.resolve(null),
    diskUsage: {
      get: (options) => {
        calls.push(['get', options]);
        return 'got';
      },
      children: (dir, options) => {
        calls.push(['children', dir, options]);
        return Promise.resolve('children');
      },
    },
  }));
  assert.equal(ipc.invoke('get-project-disk-usage', true), 'got');
  ipc.invoke('get-project-disk-usage', 'yes');
  ipc.invoke('get-disk-folder-children', '/d', true);
  ipc.invoke('get-disk-folder-children', '/d');
  ipc.invoke('get-disk-folder-children', '/d', false, 110);
  assert.deepEqual(calls, [
    ['get', { force: true }],
    ['get', { force: false }],
    ['children', '/d', { force: true, limit: undefined }],
    ['children', '/d', { force: false, limit: undefined }],
    ['children', '/d', { force: false, limit: 110 }],
  ]);
});

const KNOWLEDGE_METHODS = [
  'adr',
  'binary',
  'compare',
  'deleteIndex',
  'deleteInnerGraph',
  'downloadBinary',
  'getConfig',
  'getSettings',
  'globalSettings',
  'index',
  'indexAll',
  'ingestTraces',
  'ingestTracesFile',
  'installAgents',
  'lens',
  'linkCrossRepo',
  'modules',
  'prompt',
  'query',
  'restart',
  'setConfig',
  'setGlobalSettings',
  'setSettings',
  'status',
];

function knowledgeWorld({ picked = { canceled: false, filePaths: ['/picked/file'] }, failWith } = {}) {
  const calls = [];
  const errors = [];
  const ipc = fakeIpc();
  const methods = recorder(KNOWLEDGE_METHODS, calls);
  if (failWith)
    methods.status = () => {
      throw failWith;
    };
  const dialogs = [];
  knowledge.register(ipc.ipcMain, () => ({
    knowledge: methods,
    dialog: {
      showOpenDialog: (win, options) => {
        dialogs.push([win, options]);
        return Promise.resolve(picked);
      },
    },
    mainWindow: 'main-window',
    log: { error: (...args) => errors.push(args) },
  }));
  return { ipc, calls, errors, dialogs };
}

// [channel, arguments given, method called, arguments it gets]
const KNOWLEDGE_CASES = [
  ['get-knowledge-status', ['p1'], 'status', ['p1']],
  ['get-knowledge-settings', ['p1'], 'getSettings', ['p1']],
  ['set-knowledge-settings', ['p1', { a: 1 }], 'setSettings', ['p1', { a: 1 }]],
  ['set-knowledge-settings', ['p1', [1]], 'setSettings', ['p1', {}]],
  ['set-knowledge-settings', ['p1', null], 'setSettings', ['p1', {}]],
  ['knowledge-query', ['p1', '/f', 'search', { q: 1 }], 'query', ['p1', '/f', 'search', { q: 1 }]],
  ['knowledge-query', ['p1', null, null, undefined], 'query', ['p1', '', '', undefined]],
  ['knowledge-compare', ['p1', '/a', '/b', { x: 1 }], 'compare', ['p1', '/a', '/b', { x: 1 }]],
  ['knowledge-prompt', ['p1', '/f', 'name', { x: 1 }], 'prompt', ['p1', '/f', 'name', { x: 1 }]],
  ['knowledge-prompt', ['p1', '', '', 'bad'], 'prompt', ['p1', '', '', {}]],
  ['knowledge-index', ['p1', '/f', { mode: 'full', other: 1 }], 'index', ['p1', '/f', { mode: 'full' }]],
  ['knowledge-index-all', ['p1', { mode: 'fast' }], 'indexAll', ['p1', { mode: 'fast' }]],
  ['knowledge-link-cross-repo', ['p1'], 'linkCrossRepo', ['p1']],
  ['knowledge-delete-index', ['p1', '/f'], 'deleteIndex', ['p1', '/f']],
  ['knowledge-modules', ['p1', '/f'], 'modules', ['p1', '/f']],
  ['knowledge-delete-inner-graph', ['p1', '/f', 'inner'], 'deleteInnerGraph', ['p1', '/f', 'inner']],
  ['knowledge-delete-inner-graph', ['p1', '/f'], 'deleteInnerGraph', ['p1', '/f', '']],
  ['knowledge-adr', ['p1', '/f', { a: 1 }], 'adr', ['p1', '/f', { a: 1 }]],
  ['knowledge-ingest-traces', ['p1', '/f', { a: 1 }], 'ingestTraces', ['p1', '/f', { a: 1 }]],
  ['get-knowledge-config', [], 'getConfig', []],
  ['set-knowledge-config', ['k', 'v'], 'setConfig', ['k', 'v']],
  ['set-knowledge-config', [undefined, null], 'setConfig', ['', '']],
  ['set-knowledge-global', [{ a: 1 }], 'setGlobalSettings', [{ a: 1 }]],
  ['knowledge-lens', ['p1', '/f', 'ws'], 'lens', ['p1', '/f', 'ws']],
  ['knowledge-lens', ['p1'], 'lens', ['p1', '', '']],
  ['knowledge-download-binary', [], 'downloadBinary', []],
  ['knowledge-restart', [], 'restart', []],
  ['get-knowledge-binary', [], 'binary', []],
  ['knowledge-install-agents', [{ dryRun: false }], 'installAgents', [{ dryRun: false }]],
  ['knowledge-install-agents', [{ dryRun: true }], 'installAgents', [{ dryRun: true }]],
  ['knowledge-install-agents', [], 'installAgents', [{ dryRun: true }]],
];

for (const [channel, args, method, expected] of KNOWLEDGE_CASES) {
  test(`${channel}(${JSON.stringify(args)}) calls knowledge.${method}`, async () => {
    const { ipc, calls } = knowledgeWorld();
    assert.deepEqual(await ipc.invoke(channel, ...args), { from: method });
    assert.deepEqual(calls, [[method, expected]]);
  });
}

test('the global settings are answered with ok, wrapped', async () => {
  const { ipc } = knowledgeWorld();
  assert.deepEqual(await ipc.invoke('get-knowledge-global'), { ok: true, settings: { from: 'globalSettings' } });
});

test('an error with a code is answered with it and not logged; one without a code is logged', async () => {
  const coded = knowledgeWorld({ failWith: Object.assign(new Error('not indexed yet'), { code: 'not-indexed' }) });
  assert.deepEqual(await coded.ipc.invoke('get-knowledge-status', 'p1'), { error: 'not indexed yet', code: 'not-indexed' });
  assert.deepEqual(coded.errors, []);
  const plain = knowledgeWorld({ failWith: new Error('boom') });
  assert.deepEqual(await plain.ipc.invoke('get-knowledge-status', 'p1'), { error: 'boom', code: null });
  assert.equal(plain.errors.length, 1);
  assert.equal(plain.errors[0][0], '[knowledge]');
});

test('traces are imported from the file the dialog returns, with the label if there is one', async () => {
  const { ipc, calls, dialogs } = knowledgeWorld();
  assert.deepEqual(await ipc.invoke('knowledge-import-traces-file', 'p1', '/f', 'run 1'), { from: 'ingestTracesFile' });
  assert.deepEqual(await ipc.invoke('knowledge-import-traces-file', 'p1', '/f'), { from: 'ingestTracesFile' });
  assert.deepEqual(calls, [
    ['ingestTracesFile', ['p1', '/f', '/picked/file', 'run 1']],
    ['ingestTracesFile', ['p1', '/f', '/picked/file', null]],
  ]);
  assert.equal(dialogs[0][0], 'main-window');
  assert.equal(dialogs[0][1].title, 'Import runtime traces');
  assert.deepEqual(dialogs[0][1].filters, [{ name: 'JSON', extensions: ['json'] }]);
});

test('a cancelled or empty dialog imports nothing and picks no binary', async () => {
  for (const picked of [
    { canceled: true, filePaths: ['/x'] },
    { canceled: false, filePaths: [] },
  ]) {
    const { ipc, calls } = knowledgeWorld({ picked });
    assert.deepEqual(await ipc.invoke('knowledge-import-traces-file', 'p1', '/f', null), { ok: false, canceled: true });
    assert.deepEqual(await ipc.invoke('knowledge-pick-binary'), { ok: false, canceled: true });
    assert.deepEqual(calls, []);
  }
});

test('the binary the dialog returns becomes the global binaryPath', async () => {
  const { ipc, calls, dialogs } = knowledgeWorld();
  assert.deepEqual(await ipc.invoke('knowledge-pick-binary'), { from: 'setGlobalSettings' });
  assert.deepEqual(calls, [['setGlobalSettings', [{ binaryPath: '/picked/file' }]]]);
  assert.deepEqual(dialogs[0][1].properties, ['openFile', 'showHiddenFiles']);
});

test('who can do with an older measurement says how old, and the computer does not measure again', async () => {
  mock.timers.enable({ apis: ['Date'], now: 10_000 });
  try {
    const ipc = fakeIpc();
    let measured = 0;
    processUsage.register(ipc.ipcMain, () => ({
      measureProcessUsage: async () => {
        measured += 1;
        return measured;
      },
      diskUsage: {},
    }));
    await ipc.invoke('get-process-usage', 20_000);
    mock.timers.setTime(29_999);
    assert.equal(await ipc.invoke('get-process-usage', 20_000), 1);
    assert.equal(await ipc.invoke('get-process-usage', 'old'), 2, 'any other value is no age');
    mock.timers.setTime(49_999);
    assert.equal(await ipc.invoke('get-process-usage', 20_000), 3);
  } finally {
    mock.timers.reset();
  }
});
