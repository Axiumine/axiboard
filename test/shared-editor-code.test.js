// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the desktop's editor and the terminal's share of language servers and checks: places, edits, JSON and the words.
const test = require('node:test');
const assert = require('node:assert/strict');
const jsonc = require('jsonc-parser');
const { positionAt, offsetAt, lineStartsOf, applyTextEdits, minimalChange } = require('../shared/src/text-edits.ts');
const { lspPlaces, shortFile } = require('../shared/src/lsp-places.ts');
const { lspLabel, lspTitle } = require('../shared/src/lsp-words.ts');
const { jsonProblems, formatJsonText, JSONC_FILE } = require('../shared/src/json-text.ts');
const { envDiagnostics, isBlank } = require('../shared/src/env-check.ts');

test('a position and its offset, there and back', () => {
  const text = 'ab\ncd\n\nefg';
  for (const offset of [0, 2, 3, 5, 6, 7, text.length]) assert.equal(offsetAt(text, lineStartsOf(text), positionAt(text, offset)), offset);
  assert.deepEqual(positionAt(text, 4), { line: 1, character: 1 });
  const edit = { range: { start: { line: 1, character: 0 }, end: { line: 1, character: 2 } }, newText: 'X' };
  assert.equal(applyTextEdits(text, [edit]), 'ab\nX\n\nefg');
  assert.deepEqual(minimalChange('abc', 'aXc'), { from: 1, to: 2, insert: 'X' });
  assert.equal(minimalChange('abc', 'abc'), null);
});

test('places come from one answer or several, and what names none is left out', () => {
  const range = { start: { line: 1, character: 2 } };
  const path = (uri) => uri.slice('file://'.length);
  assert.deepEqual(lspPlaces({ uri: 'file:///a', range }, path), [{ file: '/a', line: 1, character: 2 }]);
  const links = [{ targetUri: 'file:///b', targetRange: range }, { uri: 'file:///c' }, { range }, { uri: 'file:///d', range: {} }, { uri: 'file:///e', range: 1 }, null];
  assert.deepEqual(lspPlaces(links, path), [{ file: '/b', line: 1, character: 2 }]);
  assert.deepEqual(lspPlaces(null, path), []);
});

test("the server's words on the status line", () => {
  assert.equal(lspLabel(null), '');
  assert.equal(lspTitle(undefined), '');
  assert.equal(lspLabel({ label: 'TypeScript and JavaScript', state: 'indexing' }), '{ } TypeScript …');
  assert.equal(lspLabel({ state: 'ready' }), '{ } Language server');
  assert.equal(lspTitle({ label: 'Go', state: 'ready' }), 'Go: running');
  assert.equal(lspTitle({ label: 'Go', state: 'indexing' }), 'Go: indexing');
  assert.equal(lspTitle({ label: 'Go', state: 'error' }), 'Go: stopped with an error');
  assert.equal(lspTitle({ label: 'Go', state: 'stopped' }), 'Go: stopped');
  assert.equal(lspTitle({ label: 'Go', state: 'not-installed' }), 'Go: not installed: ');
  assert.equal(lspTitle({ label: 'Go', state: 'other' }), 'Go: other');
});

test('JSON: strict or with comments, checked and formatted', () => {
  assert.deepEqual(jsonProblems('  ', jsonc, false), []);
  assert.equal(jsonProblems('{"a":1 "b":2}', jsonc, false)[0].message, 'Comma expected');
  assert.equal(jsonProblems('[', { parse: (_text, errors) => errors.push({ error: 7, offset: 9, length: 0 }) }, false)[0].message, '7');
  assert.deepEqual(jsonProblems('{}//', jsonc, true), []);
  assert.ok(JSONC_FILE.test('/w/tsconfig.json'));
  assert.equal(formatJsonText(jsonc, '{"a":1}\n'), '{\n  "a": 1\n}\n');
  assert.ok(formatJsonText(jsonc, '{"a":1,"b":[2]}', { range: { from: 0, to: 6 }, insertSpaces: false, size: 4, eol: '\n' }).includes('"a"'));
});

test('dotenv', () => {
  assert.deepEqual(
    envDiagnostics('A=1\nB="x').map((problem) => problem.source),
    ['Env'],
  );
  assert.equal(isBlank('\t'), true);
  assert.equal(isBlank(undefined), false);
});

test('a place is named by its file, in the folder of the editor or by its last folders', () => {
  assert.equal(shortFile('/w/src/a.ts', '/w/src/b.ts'), 'b.ts');
  assert.equal(shortFile('/w/src/a.ts', '/w/src/deep/c.ts'), 'src/deep/c.ts');
  assert.equal(shortFile(null, 'C:\\w\\x\\y\\z.ts'), 'x/y/z.ts');
});
