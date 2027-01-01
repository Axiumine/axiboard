// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Rename Symbol with its list and yes, and Format Document and Selection.
import { isRecord } from '@axiboard/shared/is-record';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { V1 } from '../fixtures';
import { answer, notice, pause, titleOfDialog } from '../screen';
import { editing, fakeServer, type Editing, type ServerOptions } from './code-fake';

const CONTENT = 'const alpha = 1;\n';
const TOKEN = 'b'.repeat(64);

const onName = async (screen: Editing): Promise<void> => {
  await screen.put('alpha');
};

const FILES = Array.from({ length: 10 }, (_, at) => ({ root: '/w', relativePath: `f${at}.ts`, edits: at ? 2 : 1 }));

interface RenameOptions {
  /** What the file has on disk, as it is read each time. */
  readonly disk?: () => unknown;
  readonly made?: unknown;
  readonly planned?: unknown;
}

const onDisk = (content: string) => ({ ok: true, previewType: 'text', content, version: V1 });

function renaming({ disk = () => onDisk(CONTENT), planned = { ok: true, token: TOKEN, files: FILES }, made = { ok: true, applied: true } }: RenameOptions = {}): ServerOptions {
  return { requests: { 'read-project-file': disk, 'rename-code-symbol': (_root: unknown, _path: unknown, at: { token?: string }) => (at.token ? made : planned) } };
}

test('a rename lists the files it changes and writes them only with a yes', async (t) => {
  const server = fakeServer(renaming());
  const screen = await editing(t, server, { content: CONTENT });
  await onName(screen);
  await screen.command('rename');
  assert.equal(titleOfDialog(screen), 'Rename Symbol');
  await answer(screen, ' beta ');
  assert.equal(titleOfDialog(screen), 'Rename to "beta" in 10 files?');
  assert.match(await screen.frame(), /• f0\.ts \(1 change\)[\s\S]*• f1\.ts \(2 changes\)[\s\S]*\+ 2 more[\s\S]*changed on disk/);
  await answer(screen, true);
  assert.equal(notice(screen), 'Renamed');
  const calls = server.link.callsOf('rename-code-symbol');
  assert.deepEqual(calls[0], ['/w', 'a.ts', { line: 0, character: 6, name: 'beta', version: V1 }]);
  assert.deepEqual(calls[1], ['/w', 'a.ts', { line: 0, character: 6, name: 'beta', version: V1, token: TOKEN }]);
});

test('a no changes nothing, and neither does the same name or none', async (t) => {
  const server = fakeServer(renaming({ planned: { ok: true, token: TOKEN, files: FILES.slice(0, 1) } }));
  const screen = await editing(t, server, { content: CONTENT });
  await onName(screen);
  await screen.command('rename');
  await answer(screen, 'beta');
  assert.equal(titleOfDialog(screen), 'Rename to "beta" in 1 file?');
  await answer(screen, false);
  for (const name of ['alpha', '  ', null]) {
    await screen.command('rename');
    await answer(screen, name);
    assert.equal(titleOfDialog(screen), undefined);
  }
  assert.equal(server.link.callsOf('rename-code-symbol').length, 1);
});

test('a text that is not on disk is saved first, with a yes', async (t) => {
  let disk = 'old\n';
  const server = fakeServer(renaming({ disk: () => onDisk(disk) }));
  const screen = await editing(t, server, {
    content: CONTENT,
    save: () => {
      disk = CONTENT;
      return Promise.resolve(true);
    },
  });
  await onName(screen);
  await screen.command('rename');
  await answer(screen, 'beta');
  assert.equal(titleOfDialog(screen), 'Save the file and rename?');
  await answer(screen, false);
  assert.equal(screen.probe.saved, 0);
  await screen.command('rename');
  await answer(screen, 'beta');
  await answer(screen, true);
  assert.equal(screen.probe.saved, 1);
  assert.equal(titleOfDialog(screen), 'Rename to "beta" in 10 files?');
  await answer(screen, false);
});

test('a save that did not reach the disk, and a file that is no text, rename nothing', async (t) => {
  let disk: unknown = onDisk('old\n');
  const server = fakeServer(renaming({ disk: () => disk }));
  const screen = await editing(t, server, { content: CONTENT });
  await onName(screen);
  await screen.command('rename');
  await answer(screen, 'beta');
  disk = { ok: true, previewType: 'image', base64: 'AAAA' };
  await answer(screen, true);
  assert.equal(notice(screen), 'Not renamed: the file is not saved');
  assert.equal(server.link.callsOf('rename-code-symbol').length, 0);
});

test('a text read again while the name was asked renames nothing', async (t) => {
  let disk = CONTENT;
  const server = fakeServer(renaming({ disk: () => onDisk(disk) }));
  const screen = await editing(t, server, { content: CONTENT });
  await onName(screen);
  await screen.command('rename');
  disk = 'const other = 2;\n';
  await screen.run(() => screen.probe.area?.replaceText(disk));
  await answer(screen, 'beta');
  assert.equal(notice(screen), 'Not renamed: the text changed meanwhile');
  assert.equal(server.link.callsOf('rename-code-symbol').length, 0);
});

const draft = (filePath: string) => ({ filePath, updatedAt: 1, exists: true });

test('a file of the list with changes not saved stops the rename, before the question and after its yes', async (t) => {
  let drafts = [draft('/w/a.ts'), draft('/w/f1.ts'), draft('/w/elsewhere.ts')];
  const server = fakeServer({ ...renaming(), computer: { 'list-drafts': () => drafts } });
  const screen = await editing(t, server, { content: CONTENT });
  await onName(screen);
  await screen.command('rename');
  await answer(screen, 'beta');
  assert.equal(titleOfDialog(screen), undefined);
  assert.equal(notice(screen), 'Not renamed: save or discard the changes of f1.ts first');
  // The file of the editor is saved: its own copy stops nothing.
  drafts = [draft('/w/a.ts')];
  await screen.command('rename');
  await answer(screen, 'beta');
  drafts = [draft('/w/f2.ts'), draft('/w/f3.ts')];
  await answer(screen, true);
  assert.equal(notice(screen), 'Not renamed: save or discard the changes of f2.ts, f3.ts first');
  assert.equal(server.link.callsOf('rename-code-symbol').filter(([, , at]) => isRecord(at) && 'token' in at).length, 0);
});

test('what the engine refuses is said, before the yes and after it', async (t) => {
  const before = await editing(t, fakeServer(renaming({ planned: { ok: false, error: 'This language server cannot rename this' } })), { content: CONTENT });
  await onName(before);
  await before.command('rename');
  await answer(before, 'beta');
  assert.equal(notice(before), 'Rename failed: This language server cannot rename this');
  const after = await editing(t, fakeServer(renaming({ made: { ok: true } })), { content: CONTENT });
  await onName(after);
  await after.command('rename');
  await answer(after, 'beta');
  await answer(after, true);
  assert.equal(notice(after), 'Rename failed: nothing was changed');
});

test('no name, a server that cannot rename, and no server say so', async (t) => {
  const screen = await editing(t, fakeServer(), { content: `${CONTENT}  ` });
  await screen.put('  ', true);
  await screen.command('rename');
  assert.equal(notice(screen), 'No name under the cursor');
  const unable = await editing(t, fakeServer({ capabilities: {} }), { content: CONTENT });
  await unable.command('rename');
  assert.equal(notice(unable), 'This language server cannot rename');
  const none = await editing(t, fakeServer({ open: { unavailable: 'no-server' } }), { content: CONTENT });
  await none.command('rename');
  assert.equal(notice(none), 'Renaming needs a language server');
});

test('JSON is formatted here, its comments kept, and a selection alone', async (t) => {
  const server = fakeServer({ open: { unavailable: 'no-server' } });
  const json = await editing(t, server, { file: { root: '/w', path: 'a.json' }, content: '{"a":1, // note\n"b":[1,2]}' });
  await json.command('format');
  assert.match(json.text(), /\{\n {2}"a": 1, \/\/ note\n {2}"b": \[/);
  await json.command('format');
  const part = await editing(t, fakeServer({ open: { unavailable: 'no-server' } }), { file: { root: '/w', path: 'b.json5' }, content: '{"a":{"b":1},\n"c":2}' });
  await part.put('"c"');
  await part.command('format-selection');
  assert.match(part.text(), /"c": 2/);
  await part.run(() => part.probe.area?.setSelection(0, 6));
  await part.command('format-selection');
  assert.match(part.text(), /"a": /);
  assert.equal(server.link.callsOf('editor-format').length, 0);
});

const format = (result: unknown): ServerOptions => ({ computer: { 'editor-format': result } });

test("another language goes to the engine's formatter, and the cursor stays where it was", async (t) => {
  const server = fakeServer(format({ formatted: 'const  alpha = 1;\r\nmore();\r\n', by: 'project' }));
  const screen = await editing(t, server, { content: CONTENT, eol: '\r\n' });
  await screen.put('alpha');
  await screen.command('format');
  assert.equal(screen.text(), 'const  alpha = 1;\nmore();\n');
  assert.equal(screen.probe.area?.logicalCursor.col, 6);
  assert.deepEqual(server.link.callsOf('editor-format')[0], [{ filePath: '/w/a.ts', text: CONTENT, range: null, indentation: { insertSpaces: true, size: 2 }, eol: '\r\n' }]);
  // Alt+Shift+F as a terminal with no kitty keyboard protocol sends it.
  const asked = server.link.callsOf('editor-format').length;
  await screen.press('\u001BF');
  assert.equal(server.link.callsOf('editor-format').length, asked + 1);
  await screen.command('format');
  await screen.put('more', true);
  server.link.answer('editor-format', { formatted: 'x\n' });
  await screen.command('format');
  assert.equal(screen.text(), 'x\n');
});

test('what the formatter refuses is said, and a text that moved on is left', async (t) => {
  let give: (value: unknown) => void;
  const server = fakeServer(format(() => new Promise((resolve) => (give = resolve))));
  const screen = await editing(t, server, { content: CONTENT });
  await screen.command('format');
  await screen.type('y');
  await screen.run(() => give({ formatted: 'gone' }));
  assert.equal(screen.text(), `y${CONTENT}`);
  server.link.answer('editor-format', { ignored: true, message: 'Ignored by .prettierignore' });
  await screen.command('format');
  assert.equal(notice(screen), 'Ignored by .prettierignore');
  server.link.answer('editor-format', { error: 'failed' });
  await screen.command('format');
  assert.equal(notice(screen), 'Could not format');
  server.link.answer('editor-format', () => Promise.reject(new Error('engine gone')));
  await screen.command('format');
  assert.equal(notice(screen), 'engine gone');
});

const EDIT = [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 5 } }, newText: 'CONST' }];

test("a language the formatter does not know is the language server's", async (t) => {
  const server = fakeServer({ ...format({ unsupported: true }), replies: { 'textDocument/formatting': EDIT, 'textDocument/rangeFormatting': new Error('cannot') } });
  const screen = await editing(t, server, { content: CONTENT });
  await screen.command('format');
  assert.equal(screen.text(), 'CONST alpha = 1;\n');
  assert.deepEqual(server.of('textDocument/formatting')[0]?.params['options'], { tabSize: 2, insertSpaces: true });
  await screen.command('format-selection');
  assert.equal(notice(screen), 'Format failed: cannot');
  assert.deepEqual(server.of('textDocument/rangeFormatting')[0]?.params['range'], { start: { line: 0, character: 0 }, end: { line: 0, character: 16 } });
  const odd = await editing(t, fakeServer({ ...format(null), replies: { 'textDocument/formatting': null } }), { content: CONTENT });
  await odd.command('format');
  assert.equal(odd.text(), CONTENT);
  const none = await editing(t, fakeServer({ ...format({ unsupported: true }), capabilities: {} }), { content: CONTENT });
  await none.command('format');
  assert.equal(notice(none), 'No formatter for TypeScript');
  await none.command('format-selection');
  assert.equal(notice(none), 'No formatter for TypeScript');
});

test('JSON that cannot be formatted says why', async (t) => {
  const screen = await editing(t, fakeServer({ open: { unavailable: 'no-server' } }), { file: { root: '/w', path: 'a.json' }, content: '{}' });
  await screen.run(() => {
    const box = screen.probe.area;
    if (box) Object.defineProperty(box, 'plainText', { configurable: true, get: () => null });
  });
  await screen.command('format');
  assert.match(notice(screen) ?? '', /^Could not format: /);
});

test('a cursor inside what the formatter rewrites stays in it, and an editor that closed is left', async (t) => {
  const server = fakeServer(format({ formatted: 'const ALPHA_NAME = 1;\n' }));
  const screen = await editing(t, server, { content: CONTENT });
  await screen.put('pha');
  await screen.command('format');
  assert.equal(screen.probe.area?.logicalCursor.col, 8);
  let give: (value: unknown) => void;
  server.link.answer('editor-format', () => new Promise((resolve) => (give = resolve)));
  await screen.command('format');
  await screen.run(() => screen.probe.area?.destroy());
  await screen.run(() => give({ formatted: 'gone' }));
  assert.equal(notice(screen), undefined);
});

test('a language nothing formats says so with no server too', async (t) => {
  const screen = await editing(t, fakeServer({ ...format({ unsupported: true }), open: { unavailable: 'no-server' } }), { content: CONTENT });
  await screen.command('format');
  assert.equal(notice(screen), 'No formatter for TypeScript');
});

test('the language server has the text as it is before it formats it', async (t) => {
  const server = fakeServer({ ...format({ unsupported: true }), replies: { 'textDocument/formatting': [] } });
  const screen = await editing(t, server, { content: CONTENT });
  // Changed a moment ago: the pause before the server is told has not passed.
  await screen.run(() => {
    screen.probe.area?.replaceText('const beta = 2;\n');
    screen.probe.code?.commands.find((one) => one.id === 'format')?.run();
  });
  const told = server.sent.findIndex((one) => one.method === 'textDocument/didChange');
  const asked = server.sent.findIndex((one) => one.method === 'textDocument/formatting');
  assert.ok(told >= 0 && asked > told);
});

test('the language mode chosen by hand is formatted and checked as itself', async (t) => {
  const screen = await editing(t, fakeServer({ open: { unavailable: 'no-server' } }), { file: { root: '/w', path: 'notes.txt' }, content: '{"a":1 "b":2}', language: 'JSON' });
  await pause(screen, 600);
  assert.match(await screen.frame(), /Comma expected/);
  await screen.command('format');
  assert.match(screen.text(), /\n {2}"a": 1/);
});
