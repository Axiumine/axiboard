// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { insertCommand, readCatalog, readCatalogClis, readPalette, readUsage, runEntry } from '../../../src/views/agent-setup/catalog';
import { createFakeLink } from '../../support/fake-link';
import { fakeDialogs } from '../support/fakes';

test('the CLIs with a catalog, none from an engine without the method', async () => {
  assert.deepEqual(await readCatalogClis(createFakeLink({ 'get-command-catalog-clis': ['claude'] })), ['claude']);
  assert.deepEqual(await readCatalogClis(createFakeLink({}, { missing: ['get-command-catalog-clis'] })), []);
});

test('the catalog is asked by the session, with what the interface knows of its CLI', async () => {
  const link = createFakeLink({ 'get-command-catalog': null });
  await readCatalog(link, { sessionId: 's', isTerminal: false });
  await readCatalog(link, { sessionId: 's', isTerminal: false, runtime: 'codex', cli: 'opencode' });
  await readCatalog(link, { sessionId: 's', isTerminal: true, cli: 'opencode' });
  await readCatalog(link, { sessionId: 's', isTerminal: true, cli: null });
  assert.deepEqual(
    link.callsOf('get-command-catalog').map((params) => params[1]),
    [{ runtime: 'claude' }, { runtime: 'codex' }, { cli: 'opencode', runtime: 'terminal' }, { runtime: 'terminal' }],
  );
});

test('the use of the skills, when the engine keeps it', async () => {
  const usage = { a: { used: { count: 1 } } };
  assert.equal(await readUsage(createFakeLink({ 'get-skill-usage': usage }), 's', 'claude'), usage);
  assert.equal(await readUsage(createFakeLink({}, { missing: ['get-skill-usage'] }), 's', 'claude'), null);
});

test('Insert types the command, Run sends it too', async () => {
  const link = createFakeLink({ 'get-session-states': [{ sessionId: 's' }], 'terminal-input': null });
  const typist = { link, dialogs: fakeDialogs() };
  const into = { current: 's' };
  assert.equal(await insertCommand(typist, into, '/compact '), true);
  const waits: number[] = [];
  await runEntry(typist, into, '/compact ', (ms) => Promise.resolve(waits.push(ms)));
  await runEntry(typist, into, '/clear ');
  assert.deepEqual(
    link.callsOf('terminal-input').map((params) => params[1]),
    ['/compact ', '/compact', '\r', '/clear', '\r'],
  );
  assert.deepEqual(waits, [80]);
});

test('the palette adds the agents and squads the session can name; none where they cannot be read', async () => {
  const catalog = { cli: 'claude', target: 'agent', entries: [] };
  const agents = [{ slug: 'reviewer', name: 'Reviewer', role: 'Reads the changes' }];
  const of = async (answers: Record<string, unknown>, isTerminal = false, missing: 'get-session-agents'[] = []) => {
    const link = createFakeLink({ 'get-command-catalog': catalog, ...answers }, { missing });
    const found = await readPalette(link, { sessionId: 's', isTerminal });
    return found?.entries.map((entry) => entry.command);
  };
  assert.deepEqual(await of({ 'get-session-agents': agents }), ['@reviewer']);
  assert.deepEqual(await of({ 'get-session-agents': agents }, true), []);
  assert.deepEqual(await of({ 'get-session-agents': agents }, false, ['get-session-agents']), []);
  assert.deepEqual(await of({}), []);
  assert.equal(await of({ 'get-command-catalog': null }), undefined);
});
