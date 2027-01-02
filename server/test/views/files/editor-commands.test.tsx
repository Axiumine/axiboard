// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The desktop editor's commands in the terminal: lines, comments, case, indentation and endings, several cursors, going
// to a place, the status line and Vim mode.
import { getTreeSitterClient } from '@opentui/core';
import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { VIEWS } from '../../../src/views/files/index';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { pressKey } from '../../support/keys';
import { renderView, type Rendered } from '../../support/render-view';
import { V1, V2 } from '../fixtures';
import { answer, notice, pause, titleOfDialog, viewOf } from '../screen';

after(() => getTreeSitterClient().destroy());

const shown = new Set<Rendered>();
afterEach(async () => {
  for (const screen of shown) await screen.destroy();
  shown.clear();
});

interface Opened extends Rendered {
  readonly link: FakeLink;
  /** What a save writes now. */
  readonly saved: () => Promise<unknown>;
  readonly menu: (id: string, ...answers: (string | null)[]) => Promise<void>;
}

async function open(content: string, { path = 'a.txt', vim = false }: { path?: string; vim?: boolean } = {}): Promise<Opened> {
  const link = createFakeLink(
    { 'read-project-file': { ok: true, previewType: 'text', content, version: V1 }, 'save-project-file': { ok: true, version: V2 }, 'get-global-settings': { values: { editorPrefs: { vim } } }, 'set-global-settings': { ok: true } },
    { computer: { 'watch-file': { ok: true }, 'unwatch-file': { ok: true }, 'get-file-change-base': { base: null }, 'save-file-for-panel': { ok: true, version: V2 } } },
  );
  const screen = await renderView(viewOf(VIEWS, 'files.editor'), { projectId: 'p1', folder: '/w', focusOn: { path } }, link, { width: 140, height: 40 });
  shown.add(screen);
  await screen.settle();
  const saved = async (): Promise<unknown> => {
    await screen.press('ctrl+s');
    return link.callsOf('save-project-file').at(-1)?.[2];
  };
  const menu = async (id: string, ...answers: (string | null)[]): Promise<void> => {
    await screen.press('alt+m');
    await answer(screen, id);
    for (const one of answers) await answer(screen, one);
  };
  return { ...screen, link, saved, menu };
}

test('lines move, are copied, deleted and joined by their keys', async () => {
  const screen = await open('b\na\nc');
  await screen.press('alt+down');
  assert.equal(await screen.saved(), 'a\nb\nc');
  await screen.press('alt+up');
  assert.equal(await screen.saved(), 'b\na\nc');
  await screen.press('alt+shift+down');
  assert.equal(await screen.saved(), 'b\nb\na\nc');
  await screen.press('alt+k');
  assert.equal(await screen.saved(), 'b\na\nc');
  await screen.press('alt+j');
  assert.equal(await screen.saved(), 'b\na c');
  await screen.press('alt+shift+up');
  assert.equal(await screen.saved(), 'b\na c\na c');
});

test('the menu sorts, removes duplicates, trims and changes case', async () => {
  const screen = await open('b\na');
  await screen.menu('sort-ascending');
  assert.equal(await screen.saved(), 'a\nb');
  await screen.menu('sort-descending');
  assert.equal(await screen.saved(), 'b\na');
  const other = await open('hello  \nhello  \nx');
  await other.menu('trim');
  await other.menu('deduplicate');
  assert.equal(await other.saved(), 'hello\nx');
  await other.menu('uppercase');
  assert.equal(await other.saved(), 'HELLO\nx');
  await other.menu('lowercase');
  await other.menu('titlecase');
  assert.equal(await other.saved(), 'Hello\nx');
  await other.menu('nothing-of-the-list');
  await other.press('alt+m');
  await answer(other, null);
});

test('comments go by the language, which can be chosen', async () => {
  const screen = await open('let a;', { path: 'a.js' });
  await screen.press('alt+/');
  assert.equal(await screen.saved(), '// let a;');
  // A terminal with extended keys tells ctrl+/ apart.
  await screen.press('\x1b[27;5;47~');
  assert.equal(await screen.saved(), 'let a;');
  await screen.press('alt+shift+a');
  assert.equal(await screen.saved(), '/* let a; */');
  await screen.menu('block-comment');
  assert.equal(await screen.saved(), 'let a;');
  await screen.menu('language', 'CSS');
  await screen.press('alt+/');
  assert.equal(await screen.saved(), '/* let a; */');
  await screen.menu('language', 'Diff');
  await screen.press('alt+/');
  assert.equal(notice(screen), 'Diff has no comment for this');
  await screen.menu('language', null);
  assert.match(await screen.frame(), /Diff/);
});

test('Home, End, undo and redo are the desktop’s, by their keys and in the menu', async () => {
  const screen = await open('one\n  two\nthree');
  await screen.press('down', 'end');
  await screen.type('!');
  await screen.press('home');
  await screen.type('>');
  assert.equal(await screen.saved(), 'one\n  >two!\nthree');
  await screen.press('ctrl+z');
  assert.equal(await screen.saved(), 'one\n  two!\nthree');
  await screen.press('ctrl+y');
  assert.equal(await screen.saved(), 'one\n  >two!\nthree');
  await screen.menu('undo');
  await screen.menu('undo');
  assert.equal(await screen.saved(), 'one\n  two\nthree');
  await screen.menu('redo');
  assert.equal(await screen.saved(), 'one\n  two!\nthree');
  // The byte a terminal with no extended keys sends for Ctrl+- and Ctrl+/: it undoes, and comments nothing.
  await screen.press('ctrl+-');
  assert.equal(await screen.saved(), 'one\n  two\nthree');
  await screen.press('ctrl+end');
  await screen.type('.');
  await screen.press('ctrl+home');
  await screen.type('<');
  assert.equal(await screen.saved(), '<one\n  two\nthree.');
});

test('Ctrl+Home leaves several cursors for one at the start of the file', async () => {
  const screen = await open('aa\naa');
  await screen.press('ctrl+d', 'ctrl+d');
  await screen.press('ctrl+home');
  await screen.type('x');
  assert.equal(await screen.saved(), 'xaa\naa');
});

test('Tab indents the line, Shift+Tab takes it back, Enter keeps the indentation', async () => {
  const screen = await open('{');
  await screen.press('tab');
  assert.equal(await screen.saved(), '  {');
  await screen.press('shift+tab');
  assert.equal(await screen.saved(), '{');
  await screen.press('end', 'return');
  assert.equal(await screen.saved(), '{\n  ');
  // On an empty line the cursor goes after what Tab put there.
  const empty = await open('');
  await empty.press('tab');
  await empty.type('x');
  assert.equal(await empty.saved(), '  x');
});

test('the indentation, the line endings and wrap are chosen and shown', async () => {
  const screen = await open('a\n\tb');
  assert.match(await screen.frame(), /Ln 1, Col 1 {2}Tab Size: 4 {2}LF {2}UTF-8 {2}Markdown/);
  await screen.menu('indentation', 'spaces-4');
  assert.match(await screen.frame(), /Spaces: 4/);
  await screen.menu('indentation', 'to-spaces');
  assert.equal(await screen.saved(), 'a\n    b');
  await screen.menu('indentation', 'to-tabs');
  assert.equal(await screen.saved(), 'a\n\tb');
  await screen.menu('indentation', null);
  await screen.menu('line-endings', '\r\n');
  assert.match(await screen.frame(), /● Not saved[\s\S]*CRLF/);
  // A kind the user picked is said in the save, which goes as the window saves.
  await screen.press('ctrl+s');
  assert.deepEqual(screen.link.callsOf('save-file-for-panel').at(-1), ['/w/a.txt', 'a\r\n\tb', { expectedVersion: V2, eolChosen: true }]);
  await screen.menu('line-endings', null);
  await screen.press('alt+v');
  assert.match(await screen.frame(), /Markdown {2}Wrap/);
  await screen.menu('wrap');
  assert.doesNotMatch(await screen.frame(), /Markdown {2}Wrap/);
  assert.match(await (await open('\uFEFFx')).frame(), /UTF-8 with BOM/);
});

test('a kind of line end picked in a mixed file is a change, also the kind most lines have, and the save says it', async () => {
  const screen = await open('a\r\nb\r\nc\n');
  assert.doesNotMatch(await screen.frame(), /● Not saved/);
  screen.link.answer('save-file-for-panel', { ok: true, version: V2 });
  await screen.menu('line-endings', '\r\n');
  assert.match(await screen.frame(), /● Not saved[\s\S]*CRLF/);
  await screen.press('ctrl+s');
  assert.deepEqual(screen.link.callsOf('save-file-for-panel'), [['/w/a.txt', 'a\r\nb\r\nc\r\n', { expectedVersion: V1, eolChosen: true }]]);
  assert.deepEqual(screen.link.callsOf('save-project-file'), []);
  assert.doesNotMatch(await screen.frame(), /● Not saved/);
});

/** A link that keeps the draft it is given, as the engine does: what a file opened again finds. */
function keeping(content: string): FakeLink {
  let draft: unknown = null;
  const computer = {
    'watch-file': { ok: true },
    'unwatch-file': { ok: true },
    'get-file-change-base': { base: null },
    'save-file-for-panel': { ok: true, version: V2 },
    'draft-get': () => draft,
    'draft-set': (_path: string, given: unknown) => {
      draft = given;
      return { ok: true };
    },
  };
  return createFakeLink({ 'read-project-file': { ok: true, previewType: 'text', content, version: V1 }, 'get-global-settings': { values: { editorPrefs: { vim: false } } } }, { computer });
}

async function opened(link: FakeLink): Promise<Rendered> {
  const screen = await renderView(viewOf(VIEWS, 'files.editor'), { projectId: 'p1', folder: '/w', focusOn: { path: 'a.txt' } }, link, { width: 140, height: 40 });
  await screen.settle();
  return screen;
}

test('a kind of line end picked and not saved is there when the file is opened again', async () => {
  // In a mixed file the kind most lines have, alone and with a text typed, and in a file of one kind the other one.
  for (const [content, kind, typed, sent] of [
    ['a\r\nb\r\nc\n', '\r\n', '', 'a\r\nb\r\nc\r\n'],
    ['a\r\nb\r\nc\n', '\r\n', 'x', 'xa\r\nb\r\nc\r\n'],
    ['a\r\nb\r\n', '\n', '', 'a\nb\n'],
  ] as const) {
    const link = keeping(content);
    const first = await opened(link);
    await first.press('alt+m');
    await answer(first, 'line-endings');
    await answer(first, kind);
    if (typed) await first.type(typed);
    await first.destroy();
    const again = await opened(link);
    assert.match(await again.frame(), /● Not saved/, content);
    await again.press('ctrl+s');
    assert.deepEqual(link.callsOf('save-file-for-panel').at(-1), ['/w/a.txt', sent, { expectedVersion: V1, eolChosen: true }]);
    await again.destroy();
  }
});

test('a save with no kind picked leaves a file mixed: the kind most lines have is still a change, said by one save alone', async () => {
  const screen = await open('a\r\nb\r\nc\n');
  screen.link.answer('save-file-for-panel', { ok: true, version: V2 });
  await screen.type('x');
  await screen.press('ctrl+s');
  assert.doesNotMatch(await screen.frame(), /● Not saved/);
  await screen.menu('line-endings', '\r\n');
  assert.match(await screen.frame(), /● Not saved/);
  await screen.press('ctrl+s');
  assert.equal(screen.link.callsOf('save-file-for-panel').length, 1);
  // It is written: the next save says nothing of it.
  await screen.press('ctrl+s');
  assert.equal(screen.link.callsOf('save-file-for-panel').length, 1);
  assert.equal(screen.link.callsOf('save-project-file').length, 2);
});

test('ctrl+d takes the next occurrence, and what is typed goes to each', async () => {
  const screen = await open('ab ab ab');
  await screen.press('ctrl+d', 'ctrl+d');
  assert.match(await screen.frame(), /\(2 selections\)/);
  await screen.type('x');
  assert.equal(await screen.saved(), 'x x ab');
  await screen.press('escape');
  assert.doesNotMatch(await screen.frame(), /selections/);
});

test('all occurrences are changed at once, erased and moved together', async () => {
  const screen = await open('ab ab');
  await screen.press('alt+l', 'backspace');
  assert.equal(await screen.saved(), ' ');
  await screen.type('y');
  await screen.press('left', 'right', 'home', 'delete');
  assert.equal(await screen.saved(), ' y');
  await screen.press('end');
  assert.doesNotMatch(await screen.frame(), /selections/);
});

test('cursors above, below and at line ends write together, until something moves', async () => {
  const screen = await open('ab\ncd\nef');
  await screen.press('ctrl+alt+down', 'ctrl+alt+down');
  await screen.type('-');
  assert.equal(await screen.saved(), '-ab\n-cd\n-ef');
  await screen.press('up');
  assert.doesNotMatch(await screen.frame(), /selections/);
  const ends = await open('ab\ncd\nef');
  await ends.press('shift+down', 'shift+down', 'alt+i');
  await ends.press('return');
  assert.equal(await ends.saved(), 'ab\n\ncd\n\nef');
  const above = await open('ab\ncd');
  await above.press('down', 'ctrl+alt+up');
  assert.match(await above.frame(), /\(2 selections\)/);
  await above.menu('sort-descending');
  await above.type('z');
  assert.doesNotMatch(await above.frame(), /selections/);
});

test('go to line, to a symbol and through the folded file, and back', async () => {
  const screen = await open('function a() {\n}\nfunction b() {\n}\n', { path: 'a.js' });
  await screen.press('alt+g');
  assert.equal(titleOfDialog(screen), 'Go to Line');
  await answer(screen, '3:2');
  assert.match(await screen.frame(), /Ln 3, Col 2/);
  await screen.press('alt+g');
  await answer(screen, '3');
  assert.match(await screen.frame(), /Ln 3, Col 1/);
  await screen.press('alt+-', 'alt+-');
  assert.match(await screen.frame(), /Ln 1, Col 1/);
  await screen.press('alt+g');
  await answer(screen, null);
  await screen.press('alt+s');
  assert.equal(titleOfDialog(screen), 'Go to symbol in the file');
  await answer(screen, '1');
  assert.match(await screen.frame(), /Ln 3/);
  await screen.press('alt+s');
  await answer(screen, null);
  await screen.menu('fold-all', '1');
  assert.match(await screen.frame(), /Ln 2/);
  await screen.menu('fold-all', null);
  const plain = await open('x');
  await plain.press('alt+s');
  assert.equal(notice(plain), 'No symbols in this file');
});

test('the selection is copied and cut', async () => {
  const screen = await open('abc');
  await screen.menu('copy');
  await screen.menu('cut');
  assert.equal(await screen.saved(), 'abc');
  await screen.press('shift+right');
  await screen.menu('copy');
  await screen.menu('cut');
  assert.equal(await screen.saved(), 'bc');
});

test('a right click opens the menu, and the palette has the commands', async () => {
  const screen = await open('word');
  await screen.rightClick('word');
  assert.equal(titleOfDialog(screen), 'Editor');
  await answer(screen, null);
  const ids = screen.hosts.stores.commands.offered
    .get()
    .flat()
    .map((command) => command.id);
  assert.ok(ids.includes('editor-sort-ascending') && ids.includes('editor-save'));
  // Those of the code too: the language server and the code graph (use-code-intel.ts).
  assert.ok(ids.includes('editor-definition') && ids.includes('editor-format'));
  await screen.menu('find');
  assert.match(await screen.frame(), /Find/);
  await screen.press('escape');
  await screen.menu('reload');
  await screen.menu('save');
  assert.equal(screen.link.callsOf('save-project-file').length, 1);
});

const vim = { vim: true };

test('Vim: normal mode takes the keys, insert mode writes, and the status says which', async () => {
  const screen = await open('one two\nthree', vim);
  await pause(screen, 50);
  assert.match(await screen.frame(), /-- NORMAL --/);
  await screen.type('dd');
  assert.equal(await screen.saved(), 'three');
  await screen.type('iX');
  assert.match(await screen.frame(), /-- INSERT --/);
  await screen.press('escape');
  assert.equal(await screen.saved(), 'Xthree');
  await screen.type('u');
  await screen.press('ctrl+r');
  await screen.type('v');
  assert.match(await screen.frame(), /-- VISUAL --/);
  await screen.press('escape');
  await screen.type('d');
  await screen.press('escape');
  // The text area's own keys that erase do nothing outside insert mode.
  const before = await screen.saved();
  await screen.press('ctrl+w', 'ctrl+k', 'ctrl+u', 'ctrl+d');
  assert.equal(await screen.saved(), before);
  await screen.press('alt+v');
  assert.match(await screen.frame(), /-- NORMAL --.*Wrap/);
  await screen.press('alt+v');
});

test('Vim: / finds, and the : line writes and quits', async () => {
  const screen = await open('a\nb\nc', vim);
  await pause(screen, 50);
  await screen.type('/');
  assert.match(await screen.frame(), /Find/);
  await screen.press('escape');
  await screen.type('nN');
  const line = async (typed: string | null): Promise<void> => {
    await screen.type(':');
    assert.equal(titleOfDialog(screen), 'Vim');
    await answer(screen, typed);
  };
  await line('3');
  assert.match(await screen.frame(), /Ln 3/);
  await line('w');
  assert.equal(screen.link.callsOf('save-project-file').length, 1);
  await line('nope');
  assert.equal(notice(screen), 'Not a command here: nope');
  await line('');
  await line(null);
  const places = (): number => screen.hosts.navigation.places.get().under.length;
  await line('wq');
  await line('x');
  await line('q');
  await line('q!');
  assert.equal(screen.link.callsOf('save-project-file').length, 3);
  assert.equal(places(), 0);
  // A save the computer holds back keeps the editor open.
  screen.link.answer('save-project-file', { ok: false, code: 'CHANGED', version: V2 });
  await line('wq');
  await answer(screen, 'keep');
});

test('a grammar that answers nothing leaves the text plain', async (t) => {
  const asked = t.mock.method(getTreeSitterClient(), 'highlightOnce', () => Promise.resolve({}));
  const screen = await open('let a;', { path: 'a.js' });
  await pause(screen, 400);
  assert.ok(asked.mock.callCount() > 0);
  assert.match(await screen.frame(), /let a;/);
});

test('Vim is turned off from the menu, and a computer that refuses says so', async () => {
  const screen = await open('a', vim);
  await pause(screen, 50);
  await screen.menu('vim');
  assert.deepEqual(screen.link.callsOf('set-global-settings'), [[{ editorPrefs: { vim: false } }]]);
  screen.link.answer('set-global-settings', { ok: false, error: 'Not saved' });
  await screen.menu('vim');
  assert.equal(notice(screen), 'Not saved');
});

test('folding says how many lines each one hides', async () => {
  const screen = await open('a\n  b', { path: 'a.js' });
  await screen.menu('fold-all');
  assert.match(JSON.stringify(screen.hosts.dialogs.asked.get()[0]), /… 1 lines/);
  await answer(screen, null);
});

test('delete goes at every cursor, and a key after the one that drops them goes to the one left', async () => {
  const screen = await open('ab\ncd');
  await screen.press('ctrl+alt+down', 'delete');
  assert.equal(await screen.saved(), 'b\nd');
  await screen.run(() => {
    pressKey(screen.setup.mockInput, 'up');
    pressKey(screen.setup.mockInput, 'x');
  });
  assert.doesNotMatch(await screen.frame(), /selections/);
  assert.equal(await screen.saved(), 'xb\nd');
});

test('the other cursors are painted over the colours', async () => {
  const screen = await open('ab\ncd');
  await pause(screen, 300);
  const firstLine = (): number | undefined =>
    screen.setup.captureSpans().lines.find((line) =>
      line.spans
        .map((span) => span.text)
        .join('')
        .includes('ab'),
    )?.spans.length;
  const plain = firstLine();
  await screen.press('ctrl+alt+down');
  await pause(screen, 300);
  assert.match(await screen.frame(), /\(2 selections\)/);
  assert.notEqual(firstLine(), plain);
});
