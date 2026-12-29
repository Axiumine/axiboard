// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { insertCommand, readCatalog, readCatalogClis, readUsage, runEntry } from '../../../src/views/agent-setup/catalog';
import { fakeLink } from '../installers/fake-link';

test('the CLIs with a catalog, none from an engine without the method', async () => {
  assert.deepEqual(await readCatalogClis(fakeLink({ 'get-command-catalog-clis': ['claude'] }).link), ['claude']);
  assert.deepEqual(await readCatalogClis(fakeLink({}).link), []);
});

test('the catalog is asked by the session, with what the interface knows of its CLI', async () => {
  const { link, calls } = fakeLink({ 'get-command-catalog': null });
  await readCatalog(link, { sessionId: 's', isTerminal: false });
  await readCatalog(link, { sessionId: 's', isTerminal: false, runtime: 'codex', cli: 'opencode' });
  await readCatalog(link, { sessionId: 's', isTerminal: true, cli: 'opencode' });
  await readCatalog(link, { sessionId: 's', isTerminal: true, cli: null });
  assert.deepEqual(
    calls.map((call) => call[2]),
    [{ runtime: 'claude' }, { runtime: 'codex' }, { cli: 'opencode', runtime: 'terminal' }, { runtime: 'terminal' }],
  );
});

test('the use of the skills, when the engine keeps it', async () => {
  const usage = { a: { used: { count: 1 } } };
  assert.equal(await readUsage(fakeLink({ 'get-skill-usage': usage }).link, 's', 'claude'), usage);
  assert.equal(await readUsage(fakeLink({}).link, 's', 'claude'), null);
});

test('Insert types the command, Run sends it too', async () => {
  const { link, calls } = fakeLink({});
  await insertCommand(link, 's', '/compact ');
  const waits: number[] = [];
  await runEntry(link, 's', '/compact ', async (ms) => waits.push(ms));
  await runEntry(link, 's', '/clear ');
  assert.deepEqual(
    calls.map((call) => call[2]),
    ['/compact ', '/compact', '\r', '/clear', '\r'],
  );
  assert.deepEqual(waits, [80]);
});
