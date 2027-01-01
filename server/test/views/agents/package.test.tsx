// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Export and import of one agent: everything is shown before a folder is written or an agent made.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import type { ViewTarget } from '../../../src/ui/contract';
import { answer, notice, titleOfDialog } from '../screen';
import { agent, engine, open, row, store } from './fixtures';

const folder = mkdtempSync(join(tmpdir(), 'axiboard-package-'));
writeFileSync(join(folder, 'helper.md'), '---\nname: helper\n---\n');
after(() => rmSync(folder, { recursive: true, force: true }));

const HASH = 'a'.repeat(64);

const exported = (over: object = {}) => ({ hash: HASH, files: [{ path: 'agent.md', text: 'Read every change.' }], removed: [{ file: 'agent.md', what: 'email', count: 1 }], leftOut: ['its sessions'], ...over });

const walk = (): Record<string, unknown> => ({
  'list-folders': { path: folder, parent: null, folders: [] },
  'list-project-directory': { ok: true, entries: [{ name: 'helper.md', type: 'file' }] },
});

async function exportOf(over: Record<string, unknown> = {}, target: ViewTarget = { focusOn: { id: 'a1', name: 'Reviewer' } }) {
  const link = engine({}, { ...walk(), 'preview-agent-export': exported(), 'save-agent-export-to': { ok: true, folder: join(folder, 'reviewer') }, ...over });
  const screen = await open('agents.export', target, link);
  return { link, screen };
}

test('an export shows every file and what was taken out, and w and m change what goes in it', async () => {
  const { screen, link } = await exportOf();
  let frame = await screen.frame();
  assert.match(frame, /Export "Reviewer"/);
  assert.match(frame, /What goes in the folder: A copy to share/);
  assert.match(frame, /\[ \] Include the memory/);
  assert.match(frame, /agent\.md: email \(1\)/);
  assert.match(frame, /Not in the folder/);
  await screen.press('m');
  assert.match(await screen.frame(), /\[x\] Include the memory/);
  await screen.press('w');
  frame = await screen.frame();
  assert.match(frame, /All of it, to bring it back/);
  assert.ok(!screen.hints().some((hint) => hint.label === 'memory'));
  assert.deepEqual(link.callsOf('preview-agent-export'), [
    ['a1', false],
    ['a1', true],
    ['a1', 'all'],
  ]);
  await screen.press('f');
  await answer(screen, 'agent.md');
  assert.match(await screen.frame(), /Read every change\./);
});

test('with nothing taken out the export says so, for a copy and for all of it', async () => {
  const { screen } = await exportOf({ 'preview-agent-export': exported({ removed: [], leftOut: [] }) });
  assert.match(await screen.frame(), /No secret, path or address was found\./);
  await screen.press('w');
  assert.match(await screen.frame(), /No secret was found\./);
});

test('s picks a folder and asks before it writes there', async () => {
  const { screen, link } = await exportOf();
  await screen.press('s');
  await answer(screen, null);
  await screen.press('s');
  await answer(screen, 'here');
  assert.equal(titleOfDialog(screen), `Save a new folder in ${folder}?`);
  await answer(screen, false);
  assert.equal(link.callsOf('save-agent-export-to').length, 0);
  await screen.press('s');
  await answer(screen, 'here');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('save-agent-export-to'), [['a1', false, HASH, folder]]);
  assert.equal(notice(screen), `Exported to ${join(folder, 'reviewer')}`);
});

test('a yes with many files names the first ones and counts the others', async () => {
  const files = Array.from({ length: 13 }, (_, at) => ({ path: `f${at}.md`, text: 'x' }));
  const { screen } = await exportOf({ 'preview-agent-export': exported({ files }) });
  await screen.press('s');
  await answer(screen, 'here');
  const [asked] = screen.hosts.dialogs.asked.get();
  assert.match(asked?.kind === 'confirm' ? asked.text : '', /^13 files: f0\.md, .*f11\.md and 1 more$/);
});

test('an export that cannot be read or saved says why', async () => {
  const unread = await exportOf({ 'preview-agent-export': { error: 'Gone' } }, {});
  assert.match(await unread.screen.frame(), /Gone/);
  assert.ok(!unread.screen.hints().some((hint) => hint.label === 'save…'));
  const { screen, link } = await exportOf({ 'save-agent-export-to': { error: 'Not writable' } });
  await screen.press('s');
  await answer(screen, 'here');
  await answer(screen, true);
  assert.equal(notice(screen), 'Not writable');
  // The agent may have changed since: what would be saved is read again.
  assert.equal(link.callsOf('preview-agent-export').length, 2);
});

const preview = (over: object = {}) => ({ token: 't1', name: 'Helper', role: 'Helps', cli: 'claude', model: '', effort: '', files: [{ path: 'helper.md', text: 'Help.' }], warnings: ['It runs commands'], notes: ['No permissions taken'], isWhole: true, ...over });

const SUBAGENT = { path: '/work/fernwood/.claude/agents/helper.md', name: 'helper', description: 'Helps', source: '.claude' };

async function importer(over: Record<string, unknown> = {}, projects?: Parameters<typeof store>[0]) {
  const link = engine({}, { ...walk(), ...store(projects), 'read-agent-import': preview(), 'get-importable-subagents': [SUBAGENT], 'read-importable-subagent': preview({ isWhole: false }), 'import-agent': { id: 'new' }, ...over });
  const screen = await open('agents.import', {}, link);
  return { link, screen };
}

test('an exported folder is read, shown, and imported after a yes, as it was only when ticked', async () => {
  const { screen, link } = await importer();
  await screen.press('return');
  await answer(screen, 'here');
  let frame = await screen.frame();
  assert.match(frame, /Helper/);
  assert.match(frame, /Claude Code · default model/);
  assert.match(frame, /Look at this before approving/);
  assert.match(frame, /It runs commands/);
  assert.match(frame, /It comes not approved/);
  await screen.press('i');
  await answer(screen, false);
  await screen.press('b');
  frame = await screen.frame();
  assert.match(frame, /\[x\] Bring it back as it was/);
  assert.ok(!frame.includes('It comes not approved'));
  await screen.press('i');
  assert.equal(titleOfDialog(screen), 'Import Helper?');
  // What comes approved is not one enter away.
  const [asked] = screen.hosts.dialogs.asked.get();
  assert.equal(asked?.kind === 'confirm' && asked.danger, true);
  await answer(screen, true);
  assert.deepEqual(link.callsOf('read-agent-import'), [[{ kind: 'folder', path: folder }]]);
  assert.deepEqual(link.callsOf('import-agent'), [['t1', true]]);
  assert.deepEqual(screen.place(), { viewId: 'agents.page', target: { focusOn: { id: 'new', tab: 'overview' } } });
});

test('a subagent file is picked by walking, escape chooses another', async () => {
  const { screen, link } = await importer();
  await screen.press('down', 'return');
  await answer(screen, null);
  await screen.press('return');
  await answer(screen, `f:${join(folder, 'helper.md')}`);
  assert.deepEqual(link.callsOf('read-agent-import'), [[{ kind: 'file', path: join(folder, 'helper.md') }]]);
  await screen.press('escape');
  assert.match(await screen.frame(), /Choose a subagent file…/);
});

test('a subagent of a project is picked among those found there', async () => {
  const { screen, link } = await importer();
  await screen.press('down', 'down', 'return');
  await answer(screen, null);
  await screen.press('return');
  await answer(screen, SUBAGENT.path);
  assert.deepEqual(link.callsOf('read-importable-subagent'), [[SUBAGENT.path]]);
  const frame = await screen.frame();
  assert.ok(!frame.includes('Bring it back'));
  assert.ok(!screen.hints().some((hint) => hint.label === 'as it was'));
});

test('a project with no subagent says so, and with no project there is none to pick', async () => {
  const empty = await importer({ 'get-importable-subagents': [] });
  await empty.screen.press('down', 'down', 'return');
  assert.match(notice(empty.screen) ?? '', /No subagent found/);
  const bare = await importer({}, []);
  await bare.screen.press('down', 'down', 'return');
  assert.equal(notice(bare.screen), 'Add a project first: a session starts in a project.');
  await bare.screen.press('up', 'up', 'return');
  await answer(bare.screen, null);
  assert.equal(bare.link.callsOf('read-agent-import').length, 0);
});

test('what cannot be read or imported is said', async () => {
  const { screen, link } = await importer({ 'read-agent-import': { error: 'No agent.md' } });
  await screen.press('return');
  await answer(screen, 'here');
  assert.equal(notice(screen), 'No agent.md');
  link.answer('read-agent-import', preview());
  link.answer('import-agent', { error: 'The token is old' });
  await screen.press('return');
  await answer(screen, 'here');
  await screen.press('i');
  await answer(screen, true);
  assert.equal(notice(screen), 'The token is old');
});

test('Export is on the menu of an agent’s page', async () => {
  const link = engine({ 'get-agent-profile': agent(), 'get-agent-profiles': [row()], 'get-agent-actions': [], 'get-agent-sessions': { rows: [], total: 0 } });
  const screen = await open('agents.page', { focusOn: { id: 'a1' } }, link);
  await screen.press('o');
  await answer(screen, 'export');
  assert.deepEqual(screen.place(), { viewId: 'agents.export', target: { focusOn: { id: 'a1', name: 'Reviewer' } } });
});
