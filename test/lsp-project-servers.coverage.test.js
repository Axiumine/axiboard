// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// lsp/project-servers.ts and lsp/servers.ts where test/lsp-main.test.js does not go: a project that is not there, a
// project with no choice yet, a folder that cannot be looked at, a path that is no path, and a command with no arguments.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createProjectServers } = require(srcPaths.file('lsp/project-servers'));
const { folderKey, serverForFile, commandArgs } = require(srcPaths.file('lsp/servers'));

function fakeDb() {
  const rows = {
    projects: [
      { id: 'p1', root: '/work/p1' },
      { id: 'p2', root: '/work/p2' },
    ],
    folders: [{ projectId: 'p1', path: '/code/app' }],
    lsp: new Map(),
  };
  return {
    getProject: (id) => rows.projects.find((p) => p.id === id) || null,
    listProjects: () => rows.projects,
    listProjectFolders: (id) => rows.folders.filter((f) => f.projectId === id),
    listAllProjectFolders: () => rows.folders,
    getProjectLspServers: (id) => (rows.lsp.has(id) ? JSON.parse(rows.lsp.get(id)) : null),
    setProjectLspServers: (id, v) => {
      rows.lsp.set(id, JSON.stringify(v));
    },
  };
}

test('a project that is not there has no folders, and a path that is not absolute is in no project', () => {
  const ps = createProjectServers({ db: fakeDb(), detect: async () => ({}) });
  assert.deepEqual(ps.projectFolders('nobody'), []);
  assert.deepEqual(ps.projectFolders('p1'), ['/work/p1', '/code/app']);
  for (const nothing of ['', null, undefined, 'relative/file.ts', './x.ts']) assert.equal(ps.folderOf(nothing), null, String(nothing));
});

test('a folder that cannot be looked at is said and left out, and the others are still looked at', async () => {
  const warned = [];
  const looked = [];
  const ps = createProjectServers({
    db: fakeDb(),
    log: { warn: (message) => warned.push(message) },
    detect: async (folder) => {
      looked.push(folder);
      if (folder === '/work/p1') throw new Error('permission denied');
      return folder === '/code/app' ? { go: { files: 2, extensions: { '.go': 2 } } } : {};
    },
  });
  assert.equal(await ps.isEnabled('p1', 'go'), true);
  assert.deepEqual(warned, ['[lsp] could not look at /work/p1: permission denied']);
  assert.deepEqual(looked.sort(), ['/code/app', '/work/p1']);
  const quiet = createProjectServers({
    db: fakeDb(),
    log: {},
    detect: async () => {
      throw new Error('x');
    },
  });
  assert.equal(await quiet.isEnabled('p1', 'go'), false);
});

test('a project with no choice yet gets one from a detection again, from setting a server, and from its summary', async () => {
  const db = fakeDb();
  const ps = createProjectServers({ db, detect: async () => ({ python: { files: 1, extensions: { '.py': 1 } } }) });
  assert.equal(ps.config('p2'), null);
  const again = await ps.redetect('p2');
  assert.deepEqual([again.enabled.python, again.scanned], [true, ['/work/p2']]);
  assert.deepEqual(ps.setEnabled('p1', 'python', 1), { ok: true });
  assert.equal(ps.config('p1').enabled.python, true);
  assert.deepEqual(ps.setEnabled('nobody', 'python', true), { error: 'Project not found' });
  const fresh = createProjectServers({ db: fakeDb(), detect: async () => ({}) });
  const rows = await fresh.summary('p2', { detect: false });
  assert.equal(
    rows.every((row) => row.enabled === false && row.found === null),
    true,
  );
  assert.equal(fresh.config('p2'), null, 'looking at the summary without detecting saves nothing');
});

test('a file with no name is served by no server, a name is a key of a folder, and a command with no arguments has none', () => {
  for (const nothing of [null, undefined, '']) assert.equal(serverForFile(nothing), null);
  assert.equal(serverForFile('/a/b/main.go').languageId, 'go');
  assert.match(folderKey('/work/p1'), /^[0-9a-f]{16}$/);
  assert.notEqual(folderKey('/work/p1'), folderKey('/work/p2'));
  assert.deepEqual(commandArgs({ bin: 'tool' }, { root: '/r', dataDir: '/d' }), []);
  assert.deepEqual(commandArgs({ bin: 'tool', args: ['--stdio'] }, { root: '/r', dataDir: '/d' }), ['--stdio']);
  assert.deepEqual(commandArgs({ bin: 'tool', args: ({ root }) => [root] }, { root: '/r', dataDir: '/d' }), ['/r']);
});
