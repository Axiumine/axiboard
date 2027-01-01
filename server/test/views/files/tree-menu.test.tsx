// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menu of a row of the tree: chats, Open With, moving files in, comparing and the file beside.
import { getTreeSitterClient } from '@opentui/core';
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import type { ViewTarget } from '../../../src/ui/contract';
import { noteShown } from '../../../src/views/files/compare';
import { VIEWS } from '../../../src/views/files/index';
import { droppedPaths } from '../../../src/views/files/move-in';
import { openWithChoices } from '../../../src/views/files/open-with';
import { prefillWhenQuiet, runningChats } from '../../../src/views/files/tree-chat';
import { VIEWS as SEARCH } from '../../../src/views/search/index';
import { createPreferences } from '../../../src/ui/preferences';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import type { Rendered } from '../../support/render-view';
import { fakeDialogs, file, folder, PROJECT, V1 } from '../fixtures';
import { answer, notice, pause, titleOfDialog, viewOf } from '../screen';
import { renderView } from '../support/screens';

after(() => getTreeSitterClient().destroy());

const session = (sessionId: string, modified: string, more: object = {}) => ({ sessionId, projectPath: '/work/harbor', runtime: 'claude', modified, summary: `about ${sessionId}`, ...more });
const project = (sessions: object[]) => ({ ...PROJECT, sessions });
const listings: Record<string, unknown[]> = { '': [folder('src'), file('a.md'), file('b.bin', { viewable: false })], src: [file('src/c.ts')] };
const text = (content: string) => ({ ok: true, previewType: 'text', content, version: V1 });
const FILES: Readonly<Record<string, string>> = { 'a.md': 'one\n', 'src/c.ts': 'two\n', 'same.md': 'one\n', 'end.md': 'one', 'l.txt': 'one\n', 'r.txt': 'two\n' };

/** What moving a file out of these folders answers. */
const PASTED: Readonly<Record<string, unknown>> = { '/bad': { ok: false, error: 'No such file' }, '/odd': { ok: false } };

interface Setup {
  readonly sessions?: object[];
  readonly states?: object[];
}

const engine = ({ sessions = [], states = [] }: Setup = {}): FakeLink =>
  createFakeLink(
    {
      'get-project-tree': { projects: [project(sessions)] },
      'list-project-directory': (_root: string, rel: string) => ({ ok: true, entries: listings[rel] ?? [] }),
      'read-project-file': (_root: string, rel: string) => (FILES[rel] === undefined ? { ok: false, code: 'ENOENT' } : text(FILES[rel])),
      'manage-project-entry': { ok: true },
      'duplicate-project-entry': { ok: true },
      'paste-project-entry': { ok: true },
      'trash-project-entries': { ok: true },
      'create-project-entry': { ok: true },
      'get-session-states': states,
      'get-harnesses': [
        { id: 'claude', label: 'Claude Code', enabled: true },
        { id: 'codex', label: 'Codex', enabled: false },
      ],
      'launch-session': { sessionId: 'new1' },
      'terminal-input': { ok: true },
    },
    { computer: { 'paste-project-entry': (from: string) => PASTED[from] ?? { ok: true }, 'watch-file': { ok: true }, 'unwatch-file': { ok: true } } },
  );

const tree = viewOf(VIEWS, 'files.tree');
const open = (link: FakeLink): Promise<Rendered> => renderView(tree, { projectId: 'p1' }, link, { width: 100, height: 40 });

/** The cursor on a row, then the choice of its menu. */
async function choose(screen: Rendered, downs: number, choice: string): Promise<void> {
  await screen.press('home', ...Array.from({ length: downs }, () => 'down'), '.');
  await answer(screen, choice);
}

test('the menu of a file opens it, shows who changed it, its Timeline and its symbols, and copies its paths', async () => {
  const screen = await open(engine());
  await screen.press('down', '.');
  assert.equal(titleOfDialog(screen), 'a.md');
  await answer(screen, 'Who changed it');
  assert.deepEqual(screen.place(), { viewId: 'agents.who', target: { focusOn: { filePath: '/work/harbor/a.md' } } });
  await choose(screen, 1, 'Open Timeline');
  assert.deepEqual(screen.place().target, { projectId: 'p1', folder: '/work/harbor', focusOn: { path: 'a.md' } });
  await choose(screen, 1, 'Symbols in Node Knowledge');
  assert.deepEqual(screen.place().target.focusOn, { tab: 'search', files: 'a.md' });
  await choose(screen, 1, 'Copy Path');
  assert.match(notice(screen) ?? '', /clipboard|cannot copy/);
  await choose(screen, 1, 'Copy Relative Path');
  await screen.press('p', 'shift+p');
  await screen.press('y');
  assert.deepEqual(screen.place(), { viewId: 'knowledge.graph', target: { projectId: 'p1', folder: '/work/harbor', focusOn: { tab: 'search', files: 'a.md' } } });
  await screen.press('.');
  await answer(screen, null);
});

test('the menu of a folder finds in it, shows its Timeline, and opens all folders or none', async () => {
  const screen = await open(engine());
  await choose(screen, 0, 'Find in Folder…');
  assert.deepEqual(screen.place(), { viewId: 'search.text', target: { projectId: 'p1', folder: '/work/harbor', focusOn: { within: 'src' } } });
  await choose(screen, 0, 'Open Timeline');
  assert.deepEqual(screen.place().target.focusOn, { path: 'src', dir: '1' });
  await choose(screen, 0, 'Expand All');
  assert.match(await screen.frame(), /c\.ts/);
  await choose(screen, 0, 'Collapse All');
  assert.doesNotMatch(await screen.frame(), /c\.ts/);
  await choose(screen, 0, 'New File…');
  await answer(screen, 'x');
  await choose(screen, 0, 'New Folder…');
  await answer(screen, 'y');
  await choose(screen, 0, 'Open in Integrated Terminal');
  assert.equal(screen.place().viewId, 'terminal.live');
});

test('cut, copy, paste, rename, delete and duplicate are in the menu', async () => {
  const link = engine();
  const screen = await open(link);
  await choose(screen, 1, 'Paste');
  await choose(screen, 1, 'Cut');
  await choose(screen, 0, 'Paste');
  await choose(screen, 1, 'Copy');
  await choose(screen, 0, 'Paste');
  assert.deepEqual(
    link.callsOf('paste-project-entry').map((call) => call.at(-1)),
    ['move', 'copy'],
  );
  await choose(screen, 1, 'Rename…');
  await answer(screen, 'z.md');
  await choose(screen, 1, 'Delete');
  await answer(screen, true);
  await choose(screen, 1, 'Duplicate');
  assert.equal(link.callsOf('manage-project-entry').length, 1);
  assert.equal(link.callsOf('trash-project-entries').length, 1);
  assert.equal(link.callsOf('duplicate-project-entry').length, 1);
  // A right click is on its own row, and on all the ticked ones where it is one of them.
  await screen.press('home');
  await screen.rightClick('a.md');
  await answer(screen, 'Delete');
  assert.equal(titleOfDialog(screen), 'Move “a.md” to the Trash?');
  await answer(screen, false);
  await screen.press('a');
  await screen.rightClick('a.md');
  await answer(screen, 'Delete');
  assert.equal(titleOfDialog(screen), 'Move 3 items to the Trash?');
  await answer(screen, false);
});

const offered = (screen: Rendered): string[] => {
  const asked = screen.hosts.dialogs.asked.get()[0];
  return asked?.kind === 'pick' ? asked.choices.filter((one) => !one.disabled).map((one) => one.id) : [];
};

test('a right click opens the menu, and a folder with nothing in it has one too', async () => {
  const screen = await open(engine());
  await screen.rightClick('a.md');
  assert.equal(titleOfDialog(screen), 'a.md');
  await answer(screen, null);
  await screen.press('end', '.');
  assert.equal(offered(screen).includes('Open to the Side'), false);
  await answer(screen, null);
  // The file selected is not compared with itself.
  await choose(screen, 1, 'Select for Compare');
  await screen.press('.');
  assert.equal(offered(screen).includes('Compare with Selected'), false);
  await answer(screen, null);
  const empty = createFakeLink({ 'get-project-tree': { projects: [PROJECT] }, 'list-project-directory': { ok: true, entries: [] } });
  const bare = await open(empty);
  await bare.press('.');
  assert.equal(titleOfDialog(bare), 'harbor');
  await answer(bare, 'Copy Path');
  await bare.press('p', 'shift+p', 'ctrl+return', 'y');
});

test('Add to Chat types the mention into the one running chat, asks between two, and says when there is none', async () => {
  const none = await open(engine());
  await choose(none, 1, 'Add File to Chat');
  assert.equal(notice(none), 'There is no running chat to add to.');
  const one = engine({ sessions: [session('s1', '2026-01-01T00:00:00Z'), session('t1', '2026-01-01T00:00:00Z', { type: 'terminal' })], states: [{ sessionId: 's1' }, { sessionId: 't1' }] });
  const screen = await open(one);
  await choose(screen, 1, 'Add File to Chat');
  assert.deepEqual(one.callsOf('terminal-input'), [['s1', '@a.md ']]);
  assert.deepEqual(screen.place(), { viewId: 'terminal.live', target: { sessionId: 's1' } });
  const two = engine({ sessions: [session('old', '2025-01-01T00:00:00Z', { runtime: null }), session('new', '2026-01-01T00:00:00Z', { runtime: 'codex' }), session('off', '')], states: [{ sessionId: 'old' }, { sessionId: 'new' }] });
  const chosen = await open(two);
  await choose(chosen, 0, 'Add Folder to Chat');
  assert.equal(titleOfDialog(chosen), 'Add to Chat');
  await answer(chosen, 'new');
  assert.deepEqual(two.callsOf('terminal-input'), [['new', 'src ']]);
  await choose(chosen, 1, 'Add File to Chat');
  await answer(chosen, 'old');
  assert.deepEqual(two.callsOf('terminal-input')[1], ['old', '@a.md ']);
  await choose(chosen, 1, 'Add File to Chat');
  await answer(chosen, null);
  assert.equal(two.callsOf('terminal-input').length, 2);
  // An engine that says nothing of its sessions has none running.
  two.answer('get-session-states', null);
  await choose(chosen, 1, 'Add File to Chat');
  assert.equal(notice(chosen), 'There is no running chat to add to.');
  // A project that is gone meanwhile has no chat to add to, and none to start.
  two.answer('get-project-tree', { projects: [] });
  await choose(chosen, 1, 'Add File to Chat');
  assert.equal(notice(chosen), 'There is no running chat to add to.');
  await choose(chosen, 1, 'Add File to New Chat');
  assert.equal(notice(chosen), 'This project is gone.');
});

test('Add to New Chat starts the CLI picked and types the mention once it is quiet', async () => {
  const link = engine({ states: [{ sessionId: 'new1' }] });
  const screen = await open(link);
  await choose(screen, 1, 'Add File to New Chat');
  assert.equal(titleOfDialog(screen), 'Add to New Chat');
  await answer(screen, 'claude');
  assert.deepEqual(link.callsOf('launch-session'), [[{ mode: 'new', projectPath: '/work/harbor', projectId: 'p1', runtime: 'claude' }]]);
  await screen.run(() => link.emit('terminal-data', 'new1', 'hello'));
  await pause(screen, 1200);
  assert.deepEqual(link.callsOf('terminal-input'), [['new1', '@a.md ']]);
  await choose(screen, 1, 'Add File to New Chat');
  await answer(screen, null);
  link.answer('get-project-tree', { projects: [{ ...PROJECT, defaultCwd: '/work/harbor/src' }] });
  await choose(screen, 1, 'Add File to New Chat');
  await answer(screen, 'claude');
  assert.deepEqual(link.callsOf('launch-session')[1], [{ mode: 'new', projectPath: '/work/harbor/src', projectId: 'p1', runtime: 'claude' }]);
});

test('a prefill waits for the quiet, follows another id, and ends with its session', async (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const link = engine({ states: [{ sessionId: 'b' }] });
  const typist = { link, dialogs: fakeDialogs() };
  prefillWhenQuiet(typist, 'a', 'x');
  link.emit('terminal-data', 'other', 'n');
  link.emit('session-detected', 'a', 'b');
  link.emit('terminal-data', 'b', 'n');
  link.emit('terminal-data', 'b', 'n');
  context.mock.timers.tick(900);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(link.callsOf('terminal-input'), [['b', 'x']]);
  prefillWhenQuiet(typist, 'b', 'y', { quietMs: 5, deadlineMs: 10 });
  link.emit('session-forked', 'b', 'b');
  context.mock.timers.tick(10);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(link.callsOf('terminal-input').length, 2);
  prefillWhenQuiet(typist, 'b', 'z', { quietMs: 5, deadlineMs: 10 });
  link.emit('process-exited', 'b', 0);
  context.mock.timers.tick(20);
  assert.equal(link.callsOf('terminal-input').length, 2);
});

test('a name with an Enter in it is not typed into a chat', async () => {
  const link = createFakeLink({ 'get-project-tree': { projects: [project([session('s1', '')])] }, 'list-project-directory': { ok: true, entries: [file('a\nb')] }, 'get-session-states': [{ sessionId: 's1' }] });
  const screen = await open(link);
  await choose(screen, 0, 'Add File to Chat');
  assert.match(notice(screen) ?? '', /control characters/);
});

test('Open With runs the program in a new terminal after a yes, and offers the last ones', async (context) => {
  const previous = { VISUAL: process.env['VISUAL'], EDITOR: process.env['EDITOR'] };
  process.env['VISUAL'] = 'code --wait';
  process.env['EDITOR'] = 'vim';
  context.after(() => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) Reflect.deleteProperty(process.env, name);
      else process.env[name] = value;
    }
  });
  const link = engine({ states: [{ sessionId: 'new1' }] });
  const screen = await open(link);
  await choose(screen, 1, 'Open With…');
  assert.equal(titleOfDialog(screen), 'Open a.md with');
  await answer(screen, 'editor');
  assert.equal(screen.place().viewId, 'files.editor');
  await choose(screen, 1, 'Open With…');
  await answer(screen, 'run:vim');
  assert.equal(titleOfDialog(screen), 'Open a.md with vim?');
  await answer(screen, false);
  assert.equal(link.callsOf('launch-session').length, 0);
  await choose(screen, 1, 'Open With…');
  await answer(screen, 'other');
  await answer(screen, ' less ');
  await answer(screen, true);
  await pause(screen, 200);
  assert.deepEqual(link.callsOf('terminal-input'), [
    ['new1', 'less /work/harbor/a.md'],
    ['new1', '\r'],
  ]);
  await choose(screen, 1, 'Open With…');
  await answer(screen, 'other');
  await answer(screen, null);
  await choose(screen, 1, 'Open With…');
  await answer(screen, null);
  await choose(screen, 1, 'Open With…');
  await answer(screen, 'other');
  await answer(screen, 'a\tb');
  assert.match(notice(screen) ?? '', /control characters/);
});

test('the programs offered, with no variable set too', () => {
  const preferences = createPreferences(null);
  assert.deepEqual(
    openWithChoices({ preferences }, false, {}).map((choice) => [choice.id, choice.disabled ?? false]),
    [
      ['editor', true],
      ['other', false],
    ],
  );
  preferences.kept.set((was) => ({ ...was, 'files.openWithRecent': ['less', 'vim', 3] }));
  assert.deepEqual(
    openWithChoices({ preferences }, true, { EDITOR: 'vim' }).map((choice) => choice.id),
    ['editor', 'run:vim', 'run:less', 'other'],
  );
});

test('a path dropped on a terminal is read as a shell reads it', () => {
  assert.deepEqual(droppedPaths(`'/a b' /c\\ d "e\\"f" '' g\\`), ['/a b', '/c d', 'e"f', '', 'g\\']);
  assert.deepEqual(droppedPaths("  'x\\y' "), ['x\\y']);
});

test('Move files here moves what is written into the folder, and says what could not', async () => {
  const link = engine();
  const screen = await open(link);
  await screen.press('m');
  await answer(screen, '/tmp/one /bad/two /odd/three');
  assert.deepEqual(link.callsOf('paste-project-entry')[0], ['/tmp', 'one', '/work/harbor', 'src', 'move']);
  assert.equal(notice(screen), '/bad/two: No such file\n/odd/three: Could not move it.');
  await choose(screen, 1, 'Move files here…');
  await answer(screen, null);
  assert.equal(link.callsOf('paste-project-entry').length, 3);
});

test('Select for Compare then Compare with Selected shows the two beside each other', async () => {
  const screen = await open(engine());
  await choose(screen, 1, 'Select for Compare');
  await screen.press('home', 'right');
  await choose(screen, 1, 'Compare with Selected');
  assert.deepEqual(screen.place(), { viewId: 'files.compare', target: { projectId: 'p1', folder: '/work/harbor', focusOn: { leftRoot: '/work/harbor', leftPath: 'a.md', path: 'src/c.ts' } } });
});

test('Open to the Side opens the file alone, then beside the one last in the editor', async () => {
  const link = engine();
  const screen = await open(link);
  await choose(screen, 1, 'Open to the Side');
  assert.equal(screen.place().viewId, 'files.editor');
  noteShown(link, { root: '/work/harbor', path: 'a.md' });
  await screen.press('ctrl+return');
  assert.equal(screen.place().viewId, 'files.editor');
  noteShown(link, { filePath: '/n/x.md' });
  await screen.press('ctrl+return');
  assert.deepEqual(screen.place(), { viewId: 'files.side', target: { projectId: 'p1', folder: '/work/harbor', focusOn: { path: 'a.md', leftFile: '/n/x.md' } } });
  noteShown(link, { root: '/work/lib', path: 'q.ts' });
  await screen.press('ctrl+return');
  assert.deepEqual(screen.place().target.focusOn, { path: 'a.md', leftRoot: '/work/lib', leftPath: 'q.ts' });
  // One read as any file of the computer is read so beside it too, and the same file is not put beside itself.
  noteShown(link, { filePath: '/n/y.md', anyPath: true });
  await screen.press('ctrl+return');
  assert.deepEqual(screen.place().target.focusOn, { path: 'a.md', leftFile: '/n/y.md', leftPanel: '1' });
  noteShown(link, { filePath: '/work/harbor/a.md' });
  await screen.press('ctrl+return');
  assert.equal(screen.place().viewId, 'files.editor');
});

const compare = viewOf(VIEWS, 'files.compare');
const compared = (focusOn: Record<string, string>): ViewTarget => ({ projectId: 'p1', folder: '/work/harbor', focusOn });

test('a comparison shows the differences, or says why there is none', async () => {
  const show = (focusOn: Record<string, string>) => renderView(compare, compared(focusOn), engine(), { width: 100 });
  const differ = await show({ leftRoot: '/work/harbor', leftPath: 'a.md', path: 'src/c.ts' });
  assert.match(await differ.frame(), /a\.md ↔ c\.ts[\s\S]*two/);
  await differ.press('ctrl+f', 'escape', 'escape');
  const same = await show({ leftRoot: '/work/harbor', leftPath: 'a.md', path: 'same.md' });
  assert.match(await same.frame(), /No differences\./);
  const ending = await show({ leftRoot: '/work/harbor', leftPath: 'a.md', path: 'end.md' });
  assert.match(await ending.frame(), /Only the newline at the end differs\./);
  const lines = (word: string): string => Array.from({ length: 1000 }, (_, at) => `${word}${at}`).join('\n');
  const far = createFakeLink({ 'read-project-file': (_root: string, rel: string) => text(lines(rel)) });
  const apart = await renderView(compare, compared({ leftRoot: '/w', leftPath: 'x', path: 'y' }), far, { width: 100 });
  assert.match(await apart.frame(), /Too many changes to show here\./);
  const missing = await show({ leftRoot: '/work/harbor', leftPath: 'nope', path: 'a.md' });
  assert.match(await missing.frame(), /nope: The file is not there any more/);
  const nothing = await show({});
  assert.match(await nothing.frame(), /Choose two files in Files\./);
  const link = createFakeLink({ 'read-project-file': { ok: false, error: 'Too big' }, 'list-project-directory': { ok: true, entries: [] } });
  const binary = await renderView(compare, compared({ leftRoot: '/w', leftPath: 'x.bin', path: 'y.bin' }), link, { width: 100 });
  assert.match(await binary.frame(), /x\.bin is not a text file, so it cannot be compared\./);
});

test('two editors side by side: F6 changes the one typed in, and Escape closes the right one', async () => {
  const side = viewOf(VIEWS, 'files.side');
  const target = compared({ path: 'r.txt', leftRoot: '/work/harbor', leftPath: 'l.txt' });
  const screen = await renderView(side, target, engine(), { width: 100 });
  assert.match(await screen.frame(), /one[\s\S]*two|two[\s\S]*one/);
  const empty = await renderView(side, { projectId: 'p1' }, engine(), { width: 100 });
  assert.match(await empty.frame(), /Choose a file in Files\./);
  await screen.type('R');
  await screen.press('f6');
  await screen.type('L');
  assert.match(await screen.frame(), /Lone/);
  // Ctrl+Y redoes in the text: it changes no side.
  await screen.press('ctrl+y');
  await screen.press('f6', 'escape');
  assert.equal(titleOfDialog(screen), 'Leave without saving?');
  await answer(screen, true);
  assert.doesNotMatch(await screen.frame(), /Rtwo/);
  assert.match(await screen.frame(), /Lone/);
  const listed = await renderView(side, compared({ path: 'a.md', leftFile: '/n/x.md' }), engine(), { width: 100 });
  assert.ok(await listed.frame());
  const link = engine();
  const outside = await renderView(side, compared({ path: 'a.md', leftFile: '/n/x.md', leftPanel: '1' }), link, { width: 100 });
  assert.ok(await outside.frame());
  assert.deepEqual(link.callsOf('read-file-for-panel'), [['/n/x.md']]);
});

test('Find in Folder starts the search in that folder, once', async () => {
  const search = viewOf(SEARCH, 'search.text');
  const link = createFakeLink({ 'get-project-tree': { projects: [PROJECT] }, 'search-project-files': { ok: true, files: [], limitHit: false } });
  const target = compared({ within: 'src' });
  const screen = await renderView(search, target, link, { width: 100 });
  assert.match(await screen.frame(), /Include src/);
  const again = await renderView(search, target, link, { width: 100 });
  assert.match(await again.frame(), /Include src/);
  const other = await renderView(search, compared({ within: 'lib' }), link, { width: 100 });
  assert.match(await other.frame(), /Include lib/);
});

test('the running chats come the most recent first, one with no date last', async () => {
  const link = engine({ sessions: [session('undated', ''), session('dated', '2026-01-02T00:00:00Z')], states: [{ sessionId: 'undated' }, { sessionId: 'dated' }] });
  assert.deepEqual(
    (await runningChats(link, 'p1')).map((one) => one.sessionId),
    ['dated', 'undated'],
  );
});
