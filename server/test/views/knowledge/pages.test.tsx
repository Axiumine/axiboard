// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A symbol's page and a project's language servers.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { select, show, status, tools } from './screen';

const SNIPPET = { qualified_name: 'a.load', name: 'load', label: 'Function', file_path: 'src/a.ts', start_line: 3, end_line: 4, source: 'one\ntwo\n', callers: 1, callees: 0, caller_names: ['a.run'] };
const target = { projectId: 'p1', focusOn: { name: 'a.load' } };
const graph = (answer: unknown) => ({ 'get-knowledge-status': status(), 'knowledge-query': tools({ get_code_snippet: answer }) });

test('a symbol: its code beside who calls it', async () => {
  const screen = await show('knowledge.symbol', target, graph(SNIPPET));
  assert.match(await screen.frame(), /Function load · src\/a\.ts:3-4/);
  await screen.press('tab');
  assert.ok(screen.hints().some((hint) => hint.label === 'calls'));
  await screen.press('tab', 'return');
  await select(screen, 'a.run');
  await screen.press('return');
  assert.deepEqual(screen.place().target, { projectId: 'p1', folder: '/work/demo', focusOn: { name: 'a.run' } });
  await screen.destroy();
});

test('a name of more than one symbol asks which', async () => {
  const screen = await show('knowledge.symbol', { ...target, folder: '/work/demo' }, graph({ status: 'ambiguous', message: 'Two of them', suggestions: [{ qn: 'x.load' }] }));
  assert.match(await screen.frame(), /Two of them/);
  await screen.press('return');
  await select(screen, 'load');
  await screen.press('return');
  assert.equal(screen.place().target.focusOn?.name, 'x.load');
  await screen.destroy();
});

test('from a symbol: its trace, its file at its line, and the other symbols of the file', async () => {
  const outline = { cols: ['qn', 'label', 'lines'], rows: [['a.save', 'Function', 9]], total: 1 };
  const screen = await show('knowledge.symbol', { ...target, folder: '/work/demo' }, { 'knowledge-query': tools({ get_code_snippet: SNIPPET, get_file_outline: outline }) });
  assert.match(await screen.frame(), /Outline of the file · 1/);
  await screen.press('t');
  assert.deepEqual(screen.place(), { viewId: 'knowledge.graph', target: { projectId: 'p1', folder: '/work/demo', focusOn: { tab: 'trace', name: 'a.load', label: 'load' } } });
  await screen.press('o');
  assert.deepEqual(screen.place(), { viewId: 'files.editor', target: { projectId: 'p1', folder: '/work/demo', focusOn: { path: 'src/a.ts', line: '3' } } });
  await select(screen, 'Function save');
  await screen.press('return');
  assert.equal(screen.place().target.focusOn?.name, 'a.save');
  await screen.destroy();
});

test('a symbol with no name and no file offers neither its trace nor its file', async () => {
  const screen = await show('knowledge.symbol', target, graph({ caller_names: [] }));
  await screen.press('t', 'o');
  assert.equal(
    screen.hints().some((hint) => hint.label === 'trace' || hint.label === 'open in Files'),
    false,
  );
  assert.equal(screen.place().viewId, 'knowledge.symbol');
  await screen.destroy();
});

test('a symbol with nothing but its answer still shows', async () => {
  const screen = await show('knowledge.symbol', target, graph({ caller_names: [] }));
  assert.match(await screen.frame(), /Called by 0/);
  await screen.destroy();
});

test('no symbol asked, or no folder', async () => {
  const none = await show('knowledge.symbol', { projectId: 'p1' }, {});
  assert.match(await none.frame(), /Pick a symbol/);
  await none.destroy();
  const bare = await show('knowledge.symbol', target, { 'get-knowledge-status': status({ folders: [] }) });
  assert.match(await bare.frame(), /no folder to index yet/);
  await bare.destroy();
});

const server = { id: 'ts', label: 'TypeScript', languages: ['typescript'], command: 'tsserver', install: 'npm i -g x', installed: true, enabled: true };
const missing = { ...server, id: 'go', label: 'Go', installed: false, enabled: false };
const lsp = (appOn: boolean) => ({ 'get-language-servers': appOn, 'lsp-project-servers': [server, missing], 'lsp-detect': [], 'set-project-lsp-server': {}, 'set-language-servers': { ok: true } });

test('language servers: on and off, the other languages, the command that installs one', async () => {
  const screen = await show('knowledge.language-servers', { projectId: 'p1' }, lsp(true));
  // The cursor starts on the first server, past the title: an installed one has no command to copy.
  assert.match(await screen.frame(), /› +TypeScript: On/);
  await screen.press('c');
  await select(screen, 'TypeScript: On');
  await screen.press('return', 'o');
  await select(screen, 'Go: Off');
  await screen.press('c');
  assert.match(await screen.frame(), /Sent to the clipboard|cannot copy/);
  await screen.press('r', 'o');
  assert.deepEqual(screen.link.callsOf('set-project-lsp-server'), [['p1', 'ts', false]]);
  assert.equal(screen.link.callsOf('lsp-detect').length, 1);
  await screen.destroy();
});

test('switched off for the whole app, it is switched on from here', async () => {
  const screen = await show('knowledge.language-servers', { projectId: 'p1' }, lsp(false));
  assert.match(await screen.frame(), /switched off for the whole app/);
  await screen.press('s');
  assert.deepEqual(screen.link.callsOf('set-language-servers'), [[true]]);
  await screen.destroy();
});

test('servers that cannot be read say why', async () => {
  const screen = await show('knowledge.language-servers', { projectId: 'p1' }, { 'get-language-servers': true, 'lsp-project-servers': { error: 'no project' } });
  assert.match(await screen.frame(), /no project/);
  await screen.destroy();
});

test('a choice or a neighbour with no name to open by opens nothing', async () => {
  const chosen = await show('knowledge.symbol', target, graph({ status: 'ambiguous', message: 'Two of them', suggestions: [{ name: 'nameless' }] }));
  await select(chosen, 'nameless');
  await chosen.press('return');
  assert.equal(chosen.place().target.focusOn?.name, 'a.load');
  await chosen.destroy();
  const code = await show('knowledge.symbol', target, graph({ ...SNIPPET, caller_names: [''] }));
  await code.press('down', 'return');
  assert.equal(code.place().target.focusOn?.name, 'a.load');
  await code.destroy();
});
