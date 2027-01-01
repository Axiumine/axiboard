// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who changed a file, from the file lists and the editor, and asking why; and asking about the text selected in a file or
// in a terminal.
import { getTreeSitterClient } from '@opentui/core';
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import type { ViewTarget } from '../../../src/ui/contract';
import { useAskSelection, whoKeys } from '../../../src/views/agents/file-agents';
import { VIEWS as FILES } from '../../../src/views/files/index';
import { SessionTerminal } from '../../../src/views/terminal/session-terminal';
import { createFakeLink } from '../../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';
import { notice } from '../screen';
import { at, viewIn } from '../support/pick';
import { renderView } from '../support/screens';
import { engine, open, row, type Computer } from './fixtures';

after(() => getTreeSitterClient().destroy());

const first = { sessionId: 's1', title: 'Fix the map', cli: 'claude', agent: { id: 'a1', name: 'Reviewer' }, edits: 1, at: '2026-12-20T10:00:00Z', pullRequests: ['https://github.com/o/r/pull/1'], canAsk: true };
const second = { sessionId: 's2', title: 'Older', cli: 'codex', agent: null, edits: 3, at: '2026-12-19T10:00:00Z', pullRequests: [], canAsk: false };

async function view(rows: unknown, computer: Computer = {}, missing: 'get-agents'[] = []) {
  const link = engine({ 'get-agent-profiles': [row()], ...computer }, { 'get-file-sessions': rows, 'get-session-states': [{ sessionId: 's1' }] }, { missing });
  const screen = await open('agents.who', { focusOn: { filePath: '/work/fernwood/map.ts' } }, link);
  return { link, screen };
}

const asked = (screen: Rendered) => screen.place().target.focusOn;

test('the sessions that wrote a file are listed with their agent and pull requests, opened and asked why', async () => {
  const { screen, link } = await view([first, second]);
  const frame = await screen.frame();
  assert.match(frame, /Who changed map\.ts[\s\S]*Changes made by shell commands do not show here/);
  assert.match(frame, /Fix the map[\s\S]*Reviewer · Claude Code · 1 edit/);
  assert.match(frame, /Older[\s\S]*Codex · 3 edits[\s\S]*github\.com\/o\/r\/pull\/1/);
  assert.deepEqual(link.callsOf('get-file-sessions'), [['/work/fernwood/map.ts']]);
  await screen.press('y');
  assert.match(notice(screen) ?? '', /clipboard|copy/);
  await screen.press('a');
  assert.deepEqual(asked(screen), { from: 's1', question: 'Why was map.ts changed this way?', agent: 'a1' });
  await screen.press('return');
  assert.deepEqual(screen.place(), { viewId: 'terminal.live', target: { sessionId: 's1' } });
  await screen.press('down', 'return');
  assert.deepEqual(screen.place(), { viewId: 'sessions.chat', target: { sessionId: 's2' } });
  assert.ok(!screen.hints().some((hint) => hint.label === 'ask why' || hint.label === 'copy pull request'));
});

test('an agent that cannot answer any more is not named, and an engine without agents asks nothing', async () => {
  const gone = await view([first], { 'get-agent-profiles': [row({ status: 'archived' })] });
  await gone.screen.press('a');
  assert.deepEqual(asked(gone.screen), { from: 's1', question: 'Why was map.ts changed this way?' });
  const old = await view([first], {}, ['get-agents']);
  assert.ok(!old.screen.hints().some((hint) => hint.label === 'ask why'));
});

test('a file no session changed says so, a refusal is shown, and escape goes back', async () => {
  const none = await view([]);
  assert.match(await none.screen.frame(), /No indexed session changed this file\./);
  const refused = await view({ error: 'No index.' });
  assert.match(await refused.screen.frame(), /No index\./);
  await refused.screen.press('escape');
  assert.equal(refused.screen.place().viewId, 'agents.who');
  const bare = await open('agents.who', {}, engine());
  assert.match(await bare.frame(), /No indexed session changed this file\./);
});

test('the key of a list of files opens it for a file, and for no other row', () => {
  const opened: unknown[] = [];
  const navigation = { open: (viewId: string, target: ViewTarget) => opened.push([viewId, target]) };
  whoKeys(navigation, '').run();
  whoKeys(navigation, '/w/a.ts').run();
  assert.deepEqual(opened, [['agents.who', { focusOn: { filePath: '/w/a.ts' } }]]);
});

test('b on a file of a session asks who changed it', async () => {
  const entry = { name: 'a.md', relativePath: 'a.md', type: 'file', size: 1, viewable: true, previewType: 'text' };
  const link = createFakeLink({}, { computer: { 'list-project-directory': { ok: true, entries: [entry] } } });
  const screen = await renderView(viewIn(FILES, 'files.session'), { sessionId: 's', folder: '/w' }, link, { width: 100 });
  await screen.press('b');
  assert.deepEqual(screen.place(), { viewId: 'agents.who', target: { focusOn: { filePath: '/w/a.md' } } });
});

const text = { ok: true, previewType: 'text', content: 'one two\n', version: '1'.repeat(40) };

async function editor(target: ViewTarget, missing: ('get-agents' | 'get-file-sessions')[] = [], focused = true) {
  const link = createFakeLink({ 'read-project-file': text }, { computer: { 'watch-file': { ok: true }, 'unwatch-file': { ok: true } }, missing });
  const screen = await renderView(viewIn(FILES, 'files.editor'), target, link, { width: 100, focused });
  const command = (id: string) =>
    screen.hosts.stores.commands.offered
      .get()
      .flat()
      .find((one) => one.id === id);
  return { screen, command };
}

test('in the editor ctrl+g and the palette ask about the selected text, and say who changed the file', async () => {
  const { screen, command } = await editor({ projectId: 'p1', folder: '/w', focusOn: { path: 'notes.txt' } });
  await screen.press('shift+right', 'shift+right', 'ctrl+g');
  assert.deepEqual(screen.place(), { viewId: 'agents.ask', target: { projectId: 'p1', focusOn: { text: 'on' } } });
  await screen.run(() => command('file-who')?.run());
  assert.deepEqual(screen.place(), { viewId: 'agents.who', target: { focusOn: { filePath: '/w/notes.txt' } } });
  await screen.run(() => command('file-ask')?.run());
  assert.equal(screen.place().viewId, 'agents.ask');
});

test("a session's file is asked from its session, with no text where none is selected; an older engine has neither", async () => {
  const own = await editor({ sessionId: 's1', folder: '/w', focusOn: { path: 'notes.txt' } });
  await own.screen.press('ctrl+g');
  assert.deepEqual(own.screen.place().target, { focusOn: { from: 's1' } });
  const old = await editor({ folder: '/w', focusOn: { path: 'notes.txt' } }, ['get-agents', 'get-file-sessions']);
  assert.equal(old.command('file-ask'), undefined);
  assert.equal(old.command('file-who'), undefined);
  assert.ok(!old.screen.hints().some((hint) => hint.label === 'ask an agent'));
  // An editor without the keyboard offers no command.
  const away = await editor({ folder: '/w', focusOn: { path: 'notes.txt' } }, [], false);
  assert.equal(away.command('file-ask'), undefined);
});

test('the palette asks about the text selected in a terminal', async () => {
  const link = createFakeLink({
    'fit-terminal': { cols: 100, rows: 24 },
    'attach-terminal': (id: unknown) => {
      link.emit('terminal-reset', id, 'last NEEDLE here\r\n', 0, null);
      return { seq: 0 };
    },
    'detach-terminal': true,
    'unfit-terminal': null,
    'set-viewing': true,
    'terminal-input': true,
    'get-projects': [],
    'get-project-tree': { projects: [] },
  });
  const hosts = createHosts(link, 'terminal.live', { sessionId: 's' });
  const screen = await renderInShell(<SessionTerminal sessionId="s" front focused onPress={() => undefined} onResumed={() => undefined} />, hosts, { width: 100, height: 24 });
  const ask = async () => {
    const found = hosts.stores.commands.offered
      .get()
      .flat()
      .filter((one) => one.id === 'terminal-ask');
    await screen.run(() => at(found, 0).run());
    return screen.place().target.focusOn;
  };
  assert.deepEqual(await ask(), { from: 's' });
  const rows = (await screen.frame()).split('\n');
  const y = rows.findIndex((one) => one.includes('last NEEDLE'));
  await screen.run(() => screen.setup.mockMouse.drag(5, y, 10, y));
  assert.match((await ask())?.['text'] ?? '', /NEED/);
  await screen.destroy();
});

test('what is asked about keeps the joiners of its emoji', async () => {
  const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
  function Probe(): null {
    useAskSelection(true, 's', () => family);
    return null;
  }
  const hosts = createHosts(createFakeLink({}), 'terminal.live', { sessionId: 's' });
  const screen = await renderInShell(<Probe />, hosts, { width: 40, height: 8 });
  await screen.run(() => at(hosts.stores.commands.offered.get().flat(), 0).run());
  assert.equal(screen.place().target.focusOn?.['text'], family);
  await screen.destroy();
});
