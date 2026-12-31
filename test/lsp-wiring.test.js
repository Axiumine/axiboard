// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';

// The language servers put together (app/lsp-wiring.ts): where what a server says goes, and what a paired device
// asks the code graph.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');

/** createLspWiring with a manager and an electron that are made up; `heard` keeps what reached each window. */
function wired(t) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'lsp-wiring-'));
  const heard = [];
  const made = {};
  const window = (destroyed) => ({ isDestroyed: () => destroyed, send: (...args) => heard.push(args) });
  const electron = { app: { getPath: () => userData }, BrowserWindow: {}, webContents: { fromId: (id) => window(id === 2) } };
  const manager = {
    createLspManager: (options) => {
      made.send = options.send;
      return {
        open: async () => ({ sessionId: 's1', languageId: 'typescript', timeout: 1000, state: 'ready' }),
        fromClient: (owner, sessionId, text) => {
          const { id } = JSON.parse(text);
          if (id !== undefined) setImmediate(() => options.send(owner, 'lsp-message', sessionId, JSON.stringify({ id, result: {} })));
        },
      };
    },
  };
  const load = Module._load;
  Module._load = function (request, ...rest) {
    if (request === 'electron') return electron;
    if (request === '../lsp/manager') return manager;
    return load.call(this, request, ...rest);
  };
  t.after(() => {
    Module._load = load;
    fs.rmSync(userData, { recursive: true, force: true });
  });
  const { createLspWiring } = require(paths.file('app/lsp-wiring.js'));
  const asked = [];
  const wiring = createLspWiring({
    ipcMain: { handle() {}, on() {} },
    db: { listProjects: () => [{ id: 'p', root: userData }], listAllProjectFolders: () => [] },
    log: { info() {}, warn() {}, error() {}, debug() {} },
    getSetting: () => null,
    projects: { onFolderChange() {} },
    wrappers: new Proxy({}, { get: () => (fn) => fn }),
    late: () => ({ knowledge: { query: (...args) => (asked.push(args), 'rows') } }),
  });
  return { ...wiring, send: made.send, heard, asked, root: userData };
}

test('what a server says goes to the window that asked, to the client with no window for a device, and nowhere once closed', async (t) => {
  const { codeHost, send, heard } = wired(t);
  assert.deepEqual(await codeHost.lsp.open('/srv/a.ts', '', async () => 'answered'), { answer: 'answered' });
  send(1, 'lsp-state', 's9', { state: 'ready' });
  send(2, 'lsp-state', 's9', { state: 'ready' });
  assert.deepEqual(heard, [['lsp-state', 's9', { state: 'ready' }]]);
});

test("a device's question to the code graph is asked of the project the file is in", async (t) => {
  const { codeHost, asked, root } = wired(t);
  assert.deepEqual(codeHost.graph.folderOf(path.join(root, 'a.ts')), { projectId: 'p', folder: root });
  assert.equal(await codeHost.graph.query('p', root, 'search_graph', { limit: 1 }), 'rows');
  assert.deepEqual(asked, [['p', root, 'search_graph', { limit: 1 }]]);
});
