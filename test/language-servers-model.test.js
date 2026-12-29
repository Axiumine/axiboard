// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Language servers section of a project's settings (shared/language-servers-model).
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../shared/src/language-servers-model.ts');

const server = (over) => ({ id: 'ts', label: 'TypeScript', languages: ['typescript', 'javascript'], command: 'tsserver', install: 'npm i', installed: true, enabled: false, ...over });

test('a server says what was found of its language, and the desktop’s notes', () => {
  assert.equal(M.serverHelp(server()), 'typescript, javascript · tsserver');
  const found = { extensions: { '.js': 2, '.ts': 40, '.mjs': 1, '.cjs': 3, '.tsx': 5 } };
  assert.equal(M.serverHelp(server({ found, runsProjectCode: true, weight: 'heavy', installed: false })), 'Found here: .ts 40, .tsx 5, .cjs 3, .js 2 · runs project code · heavy · not installed on the computer');
  assert.equal(M.serverHelp(server({ found: {} })), 'Found here:  · tsserver');
});

test('the servers found or on come first, the rest on demand', () => {
  const rows = [server({ id: 'a', found: { extensions: {} } }), server({ id: 'b' }), server({ id: 'c', enabled: true })];
  const { found, rest } = M.splitServers(rows);
  assert.deepEqual([found.map((r) => r.id), rest.map((r) => r.id)], [['a', 'c'], ['b']]);
  for (const words of [M.APP_OFF, M.NONE_FOUND, M.LOOKING]) assert.ok(words.length > 0);
});
