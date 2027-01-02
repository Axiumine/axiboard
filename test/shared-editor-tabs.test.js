// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor's rules both apps share: the bar of tabs, the text's indentation and line endings, a file's language, and
// the steps of a pinned item.
const test = require('node:test');
const assert = require('node:assert/strict');
const tabs = require('../shared/src/editor-tabs-model.ts');
const text = require('../shared/src/editor-text.ts');
const languages = require('../shared/src/code-languages.ts');
const { pinnedStep, pinnedShownStep } = require('../shared/src/files-sections.ts');

const bar = () => [{ id: 'a', pinned: true }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
const ids = (list) => list.map((tab) => tab.id);

test('a close takes the tabs of its menu entry, pinned ones only by itself or with all', () => {
  const list = bar();
  const [a, b] = list;
  assert.deepEqual(ids(tabs.editorTabsToClose(list, 'all', b)), ['a', 'b', 'c', 'd']);
  assert.deepEqual(ids(tabs.editorTabsToClose(list, 'close', a)), ['a']);
  assert.deepEqual(ids(tabs.editorTabsToClose(list, 'others', b)), ['c', 'd']);
  assert.deepEqual(ids(tabs.editorTabsToClose(list, 'right', b)), ['c', 'd']);
  assert.deepEqual(ids(tabs.editorTabsToClose(list, 'saved', b, (tab) => tab.id === 'c')), ['b', 'd']);
  assert.deepEqual(ids(tabs.editorTabsToClose(list, 'saved', b)), ['b', 'c', 'd']);
  assert.deepEqual(tabs.editorTabsToClose(list, 'others', { id: 'z' }), []);
  assert.deepEqual(tabs.editorTabsToClose(list, 'nothing', b), []);
});

test('pinned tabs stay first, and a pin moves a tab to where they end', () => {
  const list = bar();
  assert.deepEqual(ids(tabs.editorPinnedFirst([list[1], list[0]])), ['a', 'b']);
  const pinned = tabs.editorTabsAfterPin(list, list[2], true);
  assert.deepEqual(ids(pinned), ['a', 'c', 'b', 'd']);
  assert.equal(list[2].pinned, true);
  assert.deepEqual(ids(tabs.editorTabsAfterPin(pinned, pinned[0], false)), ['c', 'a', 'b', 'd']);
});

test('a tab says its name, with the folders or the project that tell two of one name apart', () => {
  assert.deepEqual(tabs.editorTabLabels([{ filePath: '/w/a.ts' }, { filePath: '/w/b.ts' }]), ['a.ts', 'b.ts']);
  assert.deepEqual(tabs.editorTabLabels([{ filePath: '/w/x/a.ts' }, { filePath: '/w/y/a.ts' }]), ['x/a.ts', 'y/a.ts']);
  assert.deepEqual(tabs.editorTabLabels([{ filePath: '/w/a.ts', project: 'One' }, { filePath: '/v/a.ts', project: 'Two' }, { filePath: '/u/a.ts' }]), ['One · a.ts', 'Two · a.ts', 'u/a.ts']);
  assert.deepEqual(
    tabs.editorTabLabels([
      { filePath: '/w/a.ts', project: 'One' },
      { filePath: '/v/a.ts', project: 'One' },
      { filePath: '/u/a.ts', project: 'Two' },
    ]),
    ['One · w/a.ts', 'One · v/a.ts', 'Two · a.ts'],
  );
  assert.deepEqual(
    tabs.editorTabLabels([
      { filePath: '/w/x/a.ts', project: 'Same' },
      { filePath: '/v/x/a.ts', project: 'Other' },
      { filePath: '/u/x/a.ts', project: 'Same' },
    ]),
    ['Same · w/x/a.ts', 'Other · a.ts', 'Same · u/x/a.ts'],
  );
  // One file twice: nothing tells the two apart.
  assert.deepEqual(
    tabs.editorTabLabels([
      { filePath: '/w/a.ts', project: 'One' },
      { filePath: '/w/a.ts', project: 'One' },
      { filePath: '/v/a.ts', project: 'Two' },
    ]),
    ['One · w/a.ts', 'One · w/a.ts', 'Two · a.ts'],
  );
  assert.deepEqual(tabs.editorTabLabels([{ filePath: '/' }]), ['/']);
});

test('a place is remembered once, and forgets the way forward', () => {
  const trail = { back: [], forward: [{ filePath: 'f' }] };
  tabs.rememberPlace(trail, null);
  assert.equal(trail.forward.length, 1);
  tabs.rememberPlace(trail, { filePath: 'a', line: 1 });
  tabs.rememberPlace(trail, { filePath: 'a', line: 1 });
  tabs.rememberPlace(trail, { filePath: 'a', line: 2 });
  assert.deepEqual([trail.back.length, trail.forward.length], [2, 0]);
  for (let line = 3; line < 80; line += 1) tabs.rememberPlace(trail, { filePath: 'a', line });
  assert.equal(trail.back.length, 50);
});

test('blanks, columns and indentation are read and written', () => {
  assert.equal(text.leadingBlanks(' \t x'), ' \t ');
  assert.equal(text.leadingColumns('  \tx', 4), 4);
  assert.equal(text.leadingColumns('\t  ', 4), 6);
  assert.equal(text.indentOf(6, { insertSpaces: true, size: 4 }), '      ');
  assert.equal(text.indentOf(6, { insertSpaces: false, size: 4 }), '\t  ');
  assert.equal(text.withoutEndBlanks('a \t '), 'a');
  assert.equal(text.titleCase("one two's end"), "One Two's End");
});

test('the indentation and the line endings of a file are guessed from its text', () => {
  assert.deepEqual(text.detectIndentation(null), { insertSpaces: true, size: 2, detected: false });
  assert.deepEqual(text.detectIndentation('a\n\n\tb\n\tc'), { insertSpaces: false, size: 4, detected: true });
  assert.deepEqual(text.detectIndentation('a\n    b\n        c\n    d'), { insertSpaces: true, size: 4, detected: true });
  assert.deepEqual(text.detectIndentation('a\n  b\na\n    b\n'), { insertSpaces: true, size: 2, detected: true });
  assert.equal(text.detectEol(undefined), '\n');
  assert.equal(text.detectEol('a\nb'), '\n');
  assert.equal(text.detectEol('a\r\nb\r\nc\n'), '\r\n');
  assert.equal(text.detectEol('a\r\nb\nc\nd'), '\n');
  assert.equal(text.DEFAULT_INDENT.size, 2);
  assert.ok(text.DRAFT_DELAY_MS < text.DRAFT_MAX_WAIT_MS);
});

test('a text with more than one kind of line end is told, a lone CR a kind of its own', () => {
  assert.deepEqual(
    ['a\r\nb\n', 'a\rb\n', 'a\nb\n', 'a\r\n', 'a', null, undefined].map((one) => text.isMixedEol(one)),
    [true, true, false, false, false, false, false],
  );
});

test('a file has the language of its name, then of its extension, else Markdown', () => {
  assert.equal(languages.fileLanguage('a/b.ts'), 'TypeScript');
  assert.equal(languages.fileLanguage('Dockerfile'), 'Dockerfile');
  assert.equal(languages.fileLanguage('.env.local'), 'Env');
  assert.equal(languages.fileLanguage('.env.sh'), 'Shell');
  assert.equal(languages.fileLanguage('LICENSE'), 'Markdown');
  assert.equal(languages.fileLanguage(undefined), 'Markdown');
  assert.equal(languages.findLanguage(languages.LANGUAGE_DATA, 'x.unknown'), null);
  assert.equal(languages.isEnvName('.env..a'), false);
});

test('a pinned item moves one step, among all or among those in sight', () => {
  assert.equal(pinnedStep(['a', 'b'], 'a', 1), 1);
  assert.equal(pinnedStep(['a', 'b'], 'a', -1), null);
  assert.equal(pinnedStep(['a', 'b'], 'z', 1), null);
  assert.equal(pinnedShownStep(['a', 'x', 'b'], ['a', 'b'], 'a', 1), 2);
  assert.equal(pinnedShownStep(['a', 'x'], ['a', 'b'], 'a', 1), null);
  assert.equal(pinnedShownStep(['x', 'b'], ['a', 'b'], 'a', 1), null);
  assert.equal(pinnedShownStep(['a'], ['a'], 'a', 1), null);
});
