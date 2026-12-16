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
