// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as Lsp from '../../../src/views/knowledge/lsp';
import { createFakeLink } from '../../support/fake-link';

const server = { id: 'ts', label: 'TypeScript', languages: ['typescript'], command: 'tsserver', install: 'npm i -g x', installed: true, enabled: true };
const missing = { ...server, id: 'go', label: 'Go', installed: false, enabled: false };

test('the servers are read with the switch of the whole app', async () => {
  const link = createFakeLink({ 'get-language-servers': false, 'lsp-project-servers': [server] });
  assert.deepEqual(await Lsp.readLanguageServers(link, 'p1'), { appOn: false, servers: [server] });
  const failed = createFakeLink({ 'get-language-servers': true, 'lsp-project-servers': { error: 'no project' } });
  await assert.rejects(Lsp.readLanguageServers(failed, 'p1'), /no project/);
});

test('detect, turn one on, turn them all on', async () => {
  const link = createFakeLink({ 'lsp-detect': [], 'set-project-lsp-server': {}, 'set-language-servers': {} });
  await Lsp.detectLanguages(link, 'p1');
  await Lsp.setServer(link, 'p1', { id: 'ts', enabled: true });
  await Lsp.switchOnLanguageServers(link);
  assert.deepEqual(
    link.calls.map((call) => [call.method, ...call.params]),
    [
      ['lsp-detect', 'p1'],
      ['set-project-lsp-server', 'p1', 'ts', true],
      ['set-language-servers', true],
    ],
  );
});

test('rows say on or off and how to install a missing server', () => {
  assert.equal(Lsp.serverRow(server).title, 'TypeScript: On');
  const row = Lsp.serverRow(missing);
  assert.deepEqual([row.title, row.install], ['Go: Off', 'npm i -g x']);
  assert.match(row.detail ?? '', /install: npm i -g x$/);
});

test('the other languages come when asked for, and an app switched off says so', () => {
  const read = { appOn: true, servers: [server, missing] };
  assert.equal(Lsp.serverSections(read, false).length, 1);
  assert.equal(Lsp.serverSections(read, true)[1]?.rows[0]?.id, 'go');
  assert.equal(Lsp.serverSections({ appOn: false, servers: [] }, true)[0]?.note?.startsWith('Language servers are switched off'), true);
  assert.ok(Lsp.LOOKING);
});
