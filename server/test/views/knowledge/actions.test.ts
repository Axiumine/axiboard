// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as Actions from '../../../src/views/knowledge/actions';
import { createFakeLink } from '../../support/fake-link';

const at = { projectId: 'p1', folder: '/work/demo' };
const launch = { projectId: 'p1', projectPath: '/work/demo', runtime: 'codex' };
const DONE = ['knowledge-index', 'knowledge-index-all', 'knowledge-link-cross-repo', 'knowledge-delete-index', 'knowledge-delete-inner-graph', 'set-knowledge-settings', 'attach-project-folder', 'knowledge-adr', 'create-project-entry'] as const;
const engine = (answers: Parameters<typeof createFakeLink>[0] = {}) => createFakeLink({ ...Object.fromEntries(DONE.map((method) => [method, {}])), ...answers });

test('index, link, delete, settings and attach call the engine', async () => {
  const link = engine();
  await Actions.indexFolder(link, at);
  await Actions.indexFolder(link, at, 'fast');
  await Actions.indexAll(link, 'p1', 'full');
  await Actions.linkRepositories(link, 'p1');
  await Actions.deleteGraph(link, at);
  await Actions.deleteInnerGraph(link, at, 'inner');
  await Actions.saveSettings(link, 'p1', { enabled: true });
  await Actions.attachFolder(link, 'p1', '/work/other');
  assert.deepEqual(
    link.calls.map((call) => [call.method, ...call.params]),
    [
      ['knowledge-index', 'p1', '/work/demo', {}],
      ['knowledge-index', 'p1', '/work/demo', { mode: 'fast' }],
      ['knowledge-index-all', 'p1', { mode: 'full' }],
      ['knowledge-link-cross-repo', 'p1'],
      ['knowledge-delete-index', 'p1', '/work/demo'],
      ['knowledge-delete-inner-graph', 'p1', '/work/demo', 'inner'],
      ['set-knowledge-settings', 'p1', { enabled: true }],
      ['attach-project-folder', 'p1', { path: '/work/other', mode: 'in-place' }],
    ],
  );
});

test('a decision record over 8,000 bytes is not sent', async () => {
  const link = engine();
  await Actions.saveAdr(link, at, '# Short');
  await assert.rejects(Actions.saveAdr(link, at, 'x'.repeat(8001)), /too long/);
  assert.equal(link.calls.length, 1);
  assert.equal(Actions.adrTooLong('x'.repeat(8000)), null);
});

test('the ignore rules are made only when the folder has none', async () => {
  const there = engine({ 'read-project-file': {} });
  assert.equal(await Actions.ensureIgnoreFile(there, '/work/demo'), '.cbmignore');
  assert.equal(there.calls.length, 1);
  const none = engine({
    'read-project-file': () => {
      throw new Error('no file');
    },
  });
  await Actions.ensureIgnoreFile(none, '/work/demo');
  assert.deepEqual(none.callsOf('create-project-entry'), [['/work/demo', '', '.cbmignore', 'file']]);
});

test('ask an agent: the prompt of the graph starts a session', async () => {
  const link = engine({ 'knowledge-prompt': { text: 'Explore' }, 'launch-session': { sessionId: 's1' } });
  assert.equal(await Actions.askAgent(link, '/work/demo', { kind: 'explore', question: ' How? ' }, launch), 's1');
  await Actions.askAgent(link, '/work/demo', { kind: 'review', change: ' this branch ', baseBranch: ' main ' }, launch);
  assert.deepEqual(link.callsOf('knowledge-prompt'), [
    ['p1', '/work/demo', 'explore_codebase', { question: 'How?' }],
    ['p1', '/work/demo', 'review_change_impact', { change: 'this branch', base_branch: 'main' }],
  ]);
  assert.deepEqual(link.callsOf('launch-session')[0], [{ mode: 'new', projectPath: '/work/demo', projectId: 'p1', trackId: null, runtime: 'codex', initialPrompt: 'Explore' }]);
});

test('no session without a question, or when the engine gives none', async () => {
  await assert.rejects(Actions.askAgent(engine(), '/w', { kind: 'explore', question: '  ' }, launch), /Write the question first/);
  const none = engine({ 'knowledge-prompt': { text: 'x' }, 'launch-session': {} });
  await assert.rejects(Actions.askAgent(none, '/w', { kind: 'explore', question: 'q' }, launch), /Could not start the session/);
  const mute = engine({ 'knowledge-prompt': {} });
  await assert.rejects(Actions.askAgent(mute, '/w', { kind: 'explore', question: 'q' }, launch), /Could not start the session/);
  assert.equal(mute.callsOf('launch-session').length, 0);
});

test('the traces of a file are imported, and what was recorded is said', async () => {
  const recorded = createFakeLink({}, { computer: { 'knowledge-import-traces-file': { ok: true, label: 'run', sent: 2, skipped: 0 } } });
  assert.equal(await Actions.importTraces(recorded, at, '/work/traces.json'), 'Recorded 2 call paths as "run". Names codebase-memory-mcp could not find in the graph are dropped.');
  assert.deepEqual(recorded.callsOf('knowledge-import-traces-file'), [['/work/traces.json', 'p1', '/work/demo', null]]);
  const refused = createFakeLink({}, { computer: { 'knowledge-import-traces-file': { error: 'Pick a JSON file' } } });
  await assert.rejects(Actions.importTraces(refused, at, '/work'), /Pick a JSON file/);
});
