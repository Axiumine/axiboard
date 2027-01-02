// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// The links a tap finds in a terminal (shared/src/terminal-text-links.ts): web addresses, an interface's, files.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { findGenUiLinks, findTextLinks, textLinksAt, textLinkAt, linkOfAddress } = require('../shared/src/terminal-text-links.ts');

const ID = 'aB3dE6gH9j';
const found = (text) => findTextLinks(text).map(({ kind, target, start, end }) => [kind, target, text.slice(start, end)]);

/** A terminal `cols` wide with the rows of `text`, each after the first a continuation. */
function terminal(text, cols) {
  const rows = [];
  for (let at = 0; at < text.length; at += cols) rows.push(text.slice(at, at + cols).padEnd(cols));
  const cell = { at: '', getWidth: () => 1, getChars: () => cell.at };
  const line = (row, index) => ({
    isWrapped: index > 0,
    length: cols,
    getCell(x, into = cell) {
      into.at = row[x] === ' ' ? '' : row[x];
      return into;
    },
  });
  const lines = rows.map(line);
  return { cols, buffer: { active: { length: lines.length, getLine: (y) => lines[y], getNullCell: () => cell } } };
}

test('a web address ends where the desktop ends it: a blank, a quote, a bracket, or the punctuation of the sentence', () => {
  assert.deepEqual(found('See https://example.com/a/b?c=d#e, or (http://example.org/x.html).'), [
    ['web', 'https://example.com/a/b?c=d#e', 'https://example.com/a/b?c=d#e'],
    ['web', 'http://example.org/x.html', 'http://example.org/x.html'],
  ]);
  assert.deepEqual(found('"HTTPS://EXAMPLE.COM/A" <https://example.com>'), [
    ['web', 'HTTPS://EXAMPLE.COM/A', 'HTTPS://EXAMPLE.COM/A'],
    ['web', 'https://example.com', 'https://example.com'],
  ]);
  assert.deepEqual(found('https://... http:///x ftp://example.com/'), []);
});

test('an interface, a web address and a file are told apart, and a file is not read inside the others', () => {
  assert.deepEqual(found(`axiboard-ui://${ID} (Form) at https://example.com/src/app.ts:12 and src/app.ts:12`), [
    ['web', 'https://example.com/src/app.ts:12', 'https://example.com/src/app.ts:12'],
    ['ui', ID, `axiboard-ui://${ID}`],
    ['file', 'src/app.ts:12', 'src/app.ts:12'],
  ]);
  assert.deepEqual(found('[the notes](notes.md) https://example.com/[notes.md]'), [
    ['web', 'https://example.com/[notes.md', 'https://example.com/[notes.md'],
    ['file', 'notes.md', 'notes.md'],
  ]);
});

test('the link under a cell, over the rows it wraps on', () => {
  //                     123456789012
  const term = terminal('go https://example.com/a x.md', 12);
  const web = { kind: 'web', target: 'https://example.com/a' };
  assert.deepEqual([textLinkAt(term, 3, 1), textLinkAt(term, 4, 1), textLinkAt(term, 12, 1)], [null, web, web]);
  assert.deepEqual([textLinkAt(term, 1, 2), textLinkAt(term, 12, 2)], [web, web]);
  assert.deepEqual([textLinkAt(term, 1, 3), textLinkAt(term, 2, 3), textLinkAt(term, 5, 3)], [null, { kind: 'file', target: 'x.md' }, { kind: 'file', target: 'x.md' }]);
  assert.deepEqual(
    textLinksAt(term, 2).map(({ range }) => range),
    [{ start: { x: 4, y: 1 }, end: { x: 12, y: 2 } }],
  );
  assert.deepEqual([textLinksAt(term, 9), textLinkAt(term, 1, 9)], [[], null]);
});

test('a hyperlink opens a web page or an interface, and nothing else', () => {
  assert.deepEqual(linkOfAddress(' https://example.com/a '), { kind: 'web', target: 'https://example.com/a' });
  assert.deepEqual(linkOfAddress(`axiboard-ui://${ID}`), { kind: 'ui', target: ID });
  for (const address of [`axiboard-ui://${ID}x`, `see axiboard-ui://${ID}`, `axiboard-ui://${ID} `.concat('x'), 'file:///etc/hosts', 'javascript:alert(1)', 'https://', 'https:///x', 'https://a b', '']) assert.equal(linkOfAddress(address), null, address);
});

test('every address of an interface is found with where it stands, and an id is exactly ten letters and digits', () => {
  const address = `axiboard-ui://${ID}`;
  const text = `a ${address} b ${address}x ${address}.`;
  const at = (start) => ({ id: ID, start, end: start + address.length });
  assert.deepEqual(findGenUiLinks(text), [at(text.indexOf(address)), at(text.lastIndexOf(address))]);
});
