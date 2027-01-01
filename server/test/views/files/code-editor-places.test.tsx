// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Going to a definition, its usages, implementations, type and supers, by the language server and else the code graph;
// and the counts beside the lines that declare a symbol.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answer, notice, pause, titleOfDialog } from '../screen';
import { editing, fakeServer, type Editing } from './code-fake';

const CONTENT = 'function run() {}\nrun();\nlet other = run;\n';

const at = (line: number, character: number) => ({ start: { line, character }, end: { line, character: character + 3 } });
const here = (line: number, character: number) => ({ uri: 'file:///w/a.ts', range: at(line, character) });
const there = (path: string, line = 0) => ({ uri: `file://${path}`, range: at(line, 0) });

const onCall = async (screen: Editing): Promise<void> => {
  await screen.put('run();');
};

test('one definition in this file takes the cursor there; on it, its usages are listed', async (t) => {
  const server = fakeServer({ replies: { 'textDocument/definition': here(0, 9), 'textDocument/references': [here(1, 0), here(2, 12)] } });
  const screen = await editing(t, server, { content: CONTENT });
  await onCall(screen);
  await screen.command('definition');
  assert.deepEqual(screen.cursor(), { row: 0, col: 9 });
  assert.equal(screen.probe.jumped, 1);
  await screen.command('definition');
  assert.equal(titleOfDialog(screen), 'Usages: 2');
  assert.match(await screen.frame(), /run\(\);[\s\S]*a\.ts:2/);
  await answer(screen, '1');
  assert.deepEqual(screen.cursor(), { row: 2, col: 12 });
  await screen.command('usages');
  await answer(screen, null);
  assert.deepEqual(server.of('textDocument/references').at(-1)?.params['context'], { includeDeclaration: false });
});

test('a definition elsewhere opens that file: one of the project as such, one outside by its path', async (t) => {
  const server = fakeServer({ replies: { 'textDocument/definition': there('/w/lib/b.ts', 4) } });
  const screen = await editing(t, server, { content: CONTENT });
  await onCall(screen);
  await screen.command('definition');
  assert.deepEqual(screen.place(), { viewId: 'files.editor', target: { projectId: 'p1', folder: '/w', focusOn: { path: 'lib/b.ts', line: '5', column: '1' } } });
  const outside = fakeServer({ replies: { 'textDocument/typeDefinition': there('/usr/lib/t.d.ts') } });
  const other = await editing(t, outside, { content: CONTENT });
  await onCall(other);
  await other.command('type-declaration');
  assert.deepEqual(other.place(), { viewId: 'files.listed-editor', target: { focusOn: { filePath: '/usr/lib/t.d.ts', panel: '1', line: '1', column: '1' } } });
});

/** The first file is read, the other is gone. */
const readOne = (path: unknown): Promise<unknown> => (path === '/w/one.ts' ? Promise.resolve({ ok: true, content: 'x\r\n  class One {}\n' }) : Promise.reject(new Error('gone')));

test('several places are listed with their lines, read from their files', async (t) => {
  const server = fakeServer({
    replies: { 'textDocument/implementation': [there('/w/one.ts', 1), there('/w/two.ts'), { uri: 'jdt://x', range: at(0, 0) }] },
    computer: { 'read-file-for-panel': readOne },
  });
  const screen = await editing(t, server, { content: CONTENT });
  await onCall(screen);
  await screen.command('implementation');
  assert.equal(titleOfDialog(screen), 'Implementations: 2');
  assert.match(await screen.frame(), /class One \{\}[\s\S]*two\.ts:1/);
  await answer(screen, '0');
  assert.equal(screen.place().target.focusOn?.['path'], 'one.ts');
});

test('with no server the code graph answers, and says why when it cannot', async (t) => {
  let definition: unknown = { error: 'not-indexed', locations: [] };
  const server = fakeServer({
    open: { unavailable: 'no-server' },
    computer: {
      'editor-find-definition': () => definition,
      'editor-find-usages': {
        more: true,
        locations: [
          { file: '/w/a.ts', line: 2, column: 1, name: 'main', label: 'Function', text: 'run();' },
          { file: '/w/b.ts', line: 9, column: 3, name: '', label: 'Module', text: 'run()' },
        ],
      },
      'editor-find-relatives': (_path: unknown, _at: unknown, relation: unknown) => (relation === 'supers' ? { error: 'not-indexed' } : { error: 'not-found' }),
    },
  });
  const screen = await editing(t, server, { content: CONTENT });
  await onCall(screen);
  await screen.command('definition');
  assert.equal(notice(screen), 'Not in the code graph: index the project in Node Knowledge');
  definition = { error: 'error', message: 'The graph is busy', locations: [] };
  await screen.command('definition');
  assert.equal(notice(screen), 'The graph is busy');
  definition = null;
  await screen.command('definition');
  assert.equal(notice(screen), 'No definition found');
  definition = { locations: [] };
  await screen.command('definition');
  definition = { locations: [{ file: '/w/a.ts', line: 1, column: 10, name: 'run' }] };
  await screen.command('definition');
  assert.deepEqual(screen.cursor(), { row: 0, col: 9 });
  await onCall(screen);
  await screen.command('usages');
  assert.equal(titleOfDialog(screen), 'Usages: 2+');
  assert.match(await screen.frame(), /main {2}a\.ts:2[\s\S]*b\.ts:9/);
  await answer(screen, '0');
  await screen.command('implementation');
  assert.equal(notice(screen), 'No implementation found');
  await screen.command('implements');
  assert.equal(notice(screen), 'Not in the code graph: index the project in Node Knowledge');
  assert.ok(!screen.titles().includes('Go to Type Declaration'));
});

test('with a server that found nothing, the graph is not blamed; a blank has no name', async (t) => {
  const server = fakeServer({
    replies: { 'textDocument/definition': [], 'textDocument/references': new Error('no'), 'textDocument/typeDefinition': [] },
    computer: { 'editor-find-definition': { error: 'not-indexed', locations: [] }, 'editor-find-usages': { locations: [] } },
  });
  const screen = await editing(t, server, { content: `${CONTENT}  ` });
  await onCall(screen);
  await screen.command('definition');
  assert.equal(notice(screen), 'No definition found');
  await screen.command('usages');
  assert.equal(notice(screen), 'No usages found');
  await screen.command('type-declaration');
  assert.equal(notice(screen), 'No type declaration found (it needs a language server)');
  await screen.put('  ', true);
  for (const id of ['definition', 'usages']) {
    await screen.command(id);
    assert.equal(notice(screen), 'No name under the cursor');
  }
});

test('an answer that comes after the cursor moved on does nothing', async (t) => {
  let give: (value: unknown) => void;
  const server = fakeServer({
    open: { unavailable: 'no-server' },
    computer: { 'editor-find-definition': () => new Promise((resolve) => (give = resolve)), 'editor-find-usages': () => new Promise((resolve) => (give = resolve)) },
  });
  const screen = await editing(t, server, { content: CONTENT });
  await onCall(screen);
  await screen.command('definition');
  await screen.press('right');
  await screen.run(() => give({ locations: [{ file: '/w/a.ts', line: 1, column: 10, name: 'run' }] }));
  assert.equal(screen.probe.jumped, 0);
  await screen.command('usages');
  await screen.press('right');
  await screen.run(() => give({ locations: [] }));
  assert.equal(notice(screen), undefined);
});

test('an engine that fails says so', async (t) => {
  const server = fakeServer({ open: { unavailable: 'no-server' } });
  const screen = await editing(t, server, { content: CONTENT });
  await onCall(screen);
  await screen.command('definition');
  assert.equal(notice(screen), 'No answer for editor-find-definition');
});

const COUNTS = {
  symbols: [
    { name: 'run', line: 1, users: 3, implementers: 0 },
    { name: 'other', line: 3, users: 0, implementers: 2 },
    { name: 'gone', line: 2, users: 1, implementers: 0 },
    { name: 'far', line: 900, users: 1, implementers: 0 },
  ],
};

test('each line that declares a symbol says who uses it, and the list of them goes to one', async (t) => {
  const server = fakeServer({ computer: { 'editor-usage-counts': COUNTS }, replies: { 'textDocument/implementation': [], 'textDocument/references': [] } });
  server.link.answer('editor-find-relatives', { locations: [] });
  server.link.answer('editor-find-usages', { locations: [] });
  const screen = await editing(t, server, { content: CONTENT });
  await pause(screen, 30);
  const frame = await screen.frame();
  assert.match(frame, /function run\(\) \{\} {2}used by 3/);
  assert.match(frame, /let other = run; {2}implemented by 2/);
  assert.doesNotMatch(frame, /used by 1/);
  assert.match(frame, /TypeScript {2}· {2}used by 3/);
  await screen.command('used-symbols');
  assert.equal(titleOfDialog(screen), 'Used symbols of this file');
  // A symbol no longer declared where the graph says is not listed.
  assert.doesNotMatch(await screen.frame(), /gone|far/);
  await answer(screen, '1');
  // The question is about the name, not about the first word of its line.
  assert.deepEqual(screen.cursor(), { row: 2, col: 4 });
  assert.deepEqual(server.of('textDocument/implementation').at(-1)?.params['position'], { line: 2, character: 4 });
  assert.equal(notice(screen), 'No implementation found');
  await screen.command('used-symbols');
  await answer(screen, '0');
  assert.deepEqual(server.of('textDocument/references').at(-1)?.params['position'], { line: 0, character: 9 });
  assert.equal(notice(screen), 'No usages found');
  await screen.command('used-symbols');
  await answer(screen, null);
});

test('no counts with "Usages" off, none while lines wrap, and they are read again as the graph changes', async (t) => {
  const off = fakeServer({ computer: { 'editor-usage-counts': COUNTS }, requests: { 'get-global-settings': { values: { editorPrefs: { usageHints: false } } } } });
  const screen = await editing(t, off, { content: CONTENT });
  assert.doesNotMatch(await screen.frame(), /used by/);
  const wrapped = await editing(t, fakeServer({ computer: { 'editor-usage-counts': COUNTS } }), { content: CONTENT, wrap: true });
  assert.doesNotMatch(await wrapped.frame(), /\{\} {2}used by/);
  let counts: unknown = null;
  const changing = fakeServer({ computer: { 'editor-usage-counts': () => counts } });
  const narrow = await editing(t, changing, { content: CONTENT, width: 28 });
  counts = COUNTS;
  await narrow.run(() => changing.link.emit('knowledge-changed'));
  assert.match(await narrow.frame(), /\{\} {2}use/);
});

test('a hint with no room, or on a line out of sight, is not drawn', async (t) => {
  const content = `function run() {}\n${'x\n'.repeat(40)}function later() {}\n`;
  const counts = {
    symbols: [
      { name: 'run', line: 1, users: 3, implementers: 0 },
      { name: 'later', line: 42, users: 4, implementers: 0 },
    ],
  };
  const screen = await editing(t, fakeServer({ computer: { 'editor-usage-counts': counts } }), { content, height: 10 });
  assert.match(await screen.frame(), /run\(\) \{\} {2}used by 3/);
  assert.doesNotMatch(await screen.frame(), /used by 4/);
  await screen.put('later');
  await pause(screen, 30);
  assert.match(await screen.frame(), /later\(\) \{\} {2}used by 4/);
  const tight = await editing(t, fakeServer({ computer: { 'editor-usage-counts': counts } }), { content, width: 18 });
  assert.doesNotMatch(await tight.frame(), /\{\} {2}u/);
});

test('places with no column or no line, and a list that comes after the cursor moved on', async (t) => {
  const give: ((value: unknown) => void)[] = [];
  const server = fakeServer({
    open: { unavailable: 'no-server' },
    computer: {
      'editor-find-definition': { locations: [{ file: '/w/b.ts', line: 2 }] },
      'editor-find-usages': {
        locations: [
          { file: '/w/c.ts', line: 1, column: 1, name: 'named' },
          { file: '/w/d.ts', line: 1, column: 1 },
        ],
      },
      'editor-find-relatives': null,
      'read-file-for-panel': () => new Promise((resolve) => give.push(resolve)),
    },
  });
  const screen = await editing(t, server, { content: CONTENT });
  await onCall(screen);
  await screen.command('definition');
  assert.deepEqual(screen.place().target.focusOn, { path: 'b.ts', line: '2', column: '1' });
  await screen.command('implementation');
  assert.equal(notice(screen), 'No implementation found');
  await screen.command('usages');
  await screen.press('right');
  // Both files are read: the list is ready, and the cursor has moved.
  await screen.run(() => {
    for (const read of give) read({ ok: false });
  });
  assert.equal(give.length, 2);
  assert.equal(titleOfDialog(screen), undefined);
  server.link.answer('read-file-for-panel', { ok: false });
  await screen.command('usages');
  assert.match(await screen.frame(), /named[\s\S]*d\.ts:1/);
  await answer(screen, null);
});

test('a definition of the line at a cursor on no name takes the cursor there', async (t) => {
  const server = fakeServer({ replies: { 'textDocument/definition': here(2, 4) } });
  const screen = await editing(t, server, { content: CONTENT });
  await screen.put('= run;');
  await screen.command('definition');
  assert.deepEqual(screen.cursor(), { row: 2, col: 4 });
});

test('the editor’s menu turns "Usages" off and on, as the desktop’s does', async (t) => {
  let usageHints = true;
  const server = fakeServer({
    computer: { 'editor-usage-counts': COUNTS },
    requests: {
      'get-global-settings': () => ({ values: { editorPrefs: { usageHints } }, options: {} }),
      'set-global-settings': () => {
        if (!usageHints) throw new Error('read only');
        usageHints = false;
        return { ok: true };
      },
    },
  });
  const screen = await editing(t, server, { content: CONTENT });
  assert.ok(screen.titles().includes('Usages: off'));
  await screen.command('usage-hints');
  assert.deepEqual(server.link.callsOf('set-global-settings'), [[{ editorPrefs: { usageHints: false } }]]);
  assert.ok(screen.titles().includes('Usages: on'));
  assert.doesNotMatch(await screen.frame(), /used by/);
  await screen.command('usage-hints');
  assert.equal(notice(screen), 'read only');
});
