// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Markdown readers of the command catalog where the other tests do not go: no text at all, a table row that is
// the last line of a page, and a cut that stops at the sentence before the one that would be too long.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const md = require(srcPaths.file('harnesses/commands/markdown'));

test('nothing in, nothing out', () => {
  for (const nothing of [null, undefined, '']) {
    assert.deepEqual(md.tables(nothing), []);
    assert.deepEqual(md.codeSpans(nothing), []);
    assert.equal(md.inlineText(nothing), '');
    assert.deepEqual(md.sentences(nothing), []);
    assert.equal(md.firstSentences(nothing), '');
    assert.equal(md.slug(nothing), '');
  }
});

test('a table row that ends the page, with no separator under it, is not a table', () => {
  assert.deepEqual(md.tables('# Keys\n| Shortcut | Description |'), []);
  assert.equal(md.findTable('| Shortcut | Description |', ['Shortcut']), null);
});

test('the sentences kept stop before the one that would pass the limit', () => {
  const text = 'The first one is short. The second one carries on and on and on past the limit. Third.';
  assert.equal(md.firstSentences(text, 3, 40), 'The first one is short.');
  assert.equal(md.firstSentences(text, 2, 200), 'The first one is short. The second one carries on and on and on past the limit.');
});

test('a heading may close with "#"s, and a line with a line break left in it is no heading', () => {
  const table = '| a |\n|-|\n| 1 |';
  assert.deepEqual(md.tables(`## Keys ##\n${table}`)[0].headings, ['Keys']);
  assert.deepEqual(md.tables(`## Ke\u2028ys\n${table}`)[0].headings, []);
});

test('backticks that nothing closes and brackets that open no link stay as they are', () => {
  assert.deepEqual(md.codeSpans('`b` and `` c'), ['b']);
  assert.equal(md.inlineText('see [note] and [a](b(c)) [open'), 'see [note] and a [open');
});

test('a sentence that is one long word is cut inside it', () => {
  assert.equal(md.firstSentences('abcdefghij', 1, 5), 'abcd\u2026');
});
