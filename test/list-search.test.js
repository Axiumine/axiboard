// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The search over the list of projects and sessions (shared/src/list-search.ts), and the sessions the computer finds with
// VS Code's three buttons (src/main/session-find.ts).
const srcPaths = require('../testing/paths');
const { underElectron, file } = require('../testing/electron-db');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { PLAIN_SEARCH, SEARCH_OPTIONS, isPreciseSearch, matcherOf, textMatcher, textSearchOf } = require(srcPaths.file('shared/src/list-search'));
const { findSessions } = require(srcPaths.file('session-find'));

const holds = (query, text, options = {}) => textMatcher(query, { ...PLAIN_SEARCH, ...options }).matches(text);

test('the text as it is, whatever its case, until a button says otherwise', () => {
  assert.equal(textMatcher('CART').matches('Fix the cart total'), true);
  assert.equal(holds('CART', 'Fix the cart total', { matchCase: true }), false);
  assert.equal(holds('cart', 'Cartography of the carts', { wholeWord: true }), false);
  assert.equal(holds('cart', 'The cart, empty', { wholeWord: true }), true);
  assert.equal(holds('città', 'La città nuova', { wholeWord: true }), true);
  assert.equal(holds('a.c', 'abc'), false);
  assert.equal(holds('a.c', 'abc', { isRegex: true }), true);
  assert.equal(holds('^second$', 'first\nsecond', { isRegex: true }), true, 'the ends of a line');
});

test('the same matcher answers the same for each text it is asked', () => {
  const { matches } = textMatcher('a');
  assert.deepEqual(['a', 'a', 'b', 'a'].map(matches), [true, true, false, true]);
});

test('an empty query and a missing text match nothing; a wrong expression says so', () => {
  assert.equal(holds('  ', 'anything'), false);
  assert.equal(holds('undefined', undefined), false);
  assert.equal(holds('null', null), false);
  assert.deepEqual(textMatcher('(', { ...PLAIN_SEARCH, isRegex: true }), { matches: null, error: 'Not a valid regular expression' });
  assert.equal(holds('(', 'f(x)'), true);
});

test('which searches the index cannot answer alone, and what the engine is told', () => {
  assert.equal(isPreciseSearch(PLAIN_SEARCH), false);
  assert.equal(isPreciseSearch({ ...PLAIN_SEARCH, titlesOnly: true }), false);
  for (const key of ['matchCase', 'wholeWord', 'isRegex']) assert.equal(isPreciseSearch({ ...PLAIN_SEARCH, [key]: true }), true);
  assert.deepEqual(textSearchOf({ matchCase: true, wholeWord: 'yes', titlesOnly: true }), { matchCase: true, wholeWord: false, isRegex: false });
  for (const odd of [null, undefined, 'x']) assert.deepEqual(textSearchOf(odd), { matchCase: false, wholeWord: false, isRegex: false });
  assert.deepEqual(
    SEARCH_OPTIONS.map(([key]) => key),
    Object.keys(PLAIN_SEARCH),
  );
});

test('the index narrows a plain text; a regular expression, and a text too short for it, read every session', () => {
  const asked = [];
  const rows = [
    { id: 'title', title: 'The Cart', body: '' },
    { id: 'body', title: '', body: 'a cart' },
    { id: 'other', title: 'x', body: 'cartography' },
  ];
  const texts = {
    rows(lookup) {
      asked.push(lookup);
      return rows;
    },
  };
  const options = textSearchOf({ wholeWord: true });
  assert.deepEqual(findSessions('cart', options, texts), ['title', 'body']);
  assert.deepEqual(findSessions('Cart', { ...options, matchCase: true }, texts), ['title']);
  assert.deepEqual(findSessions('a', options, texts), ['body']);
  assert.deepEqual(findSessions('cart$', textSearchOf({ isRegex: true }), texts), ['title', 'body']);
  assert.deepEqual(asked, ['cart', 'Cart', null, null]);
  assert.throws(() => findSessions('[', textSearchOf({ isRegex: true }), texts), /Not a valid regular expression/);
});

test('on the real index: sessions alone, a quote in the query, and every row for a regular expression', async () => {
  await assert.doesNotReject(
    underElectron(`
    const { findSessions, sessionTexts } = require(${file('session-find')});
    db.upsertSearchEntries([
      { id: 's1', type: 'session', folder: 'f', title: 'Say "Hello" twice', body: 'nothing' },
      { id: 's2', type: 'session', folder: 'f', title: '', body: 'say "hello" once' },
      { id: 'p1', type: 'plan', folder: null, title: 'Say "Hello"', body: '' },
    ]);
    const texts = sessionTexts(database);
    const plain = { matchCase: false, wholeWord: false, isRegex: false };
    assert.deepEqual(findSessions('"Hello"', { ...plain, matchCase: true }, texts), ['s1']);
    assert.deepEqual(findSessions('"hello"', { ...plain, wholeWord: true }, texts).sort(), ['s1', 's2']);
    assert.deepEqual(findSessions('(twice|once)$', { ...plain, isRegex: true }, texts).sort(), ['s1', 's2']);
  `),
  );
});

test('what is no regular expression, or no text, finds nothing', () => {
  assert.equal(matcherOf('(', { ...PLAIN_SEARCH, isRegex: true })('('), false);
  assert.equal(matcherOf(7)('7'), false);
  assert.equal(matcherOf('a(')('a('), true);
});
