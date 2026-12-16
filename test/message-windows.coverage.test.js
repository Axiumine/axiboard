// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// message-windows.ts: what test/session-search-messages.test.js leaves out of
// the windows of a conversation: a text cut inside an emoji, a text that is
// empty or not text, a count that is not a number, and a query that is nothing.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  MESSAGE_WINDOW, MESSAGE_TEXT_MAX,
  emptyMessageWindows, pushMessageWindow, messageWindowsOf, matchesMessageWindow, sessionsMatchingMessages, indexQueryFor, searchMessageWindows, lastMessageText,
} = require(srcPaths.file('message-windows'));

test('a text is cut before an emoji it would split, and not otherwise', () => {
  const split = `${'a'.repeat(MESSAGE_TEXT_MAX - 1)}😀 and more`;
  const [cutBefore] = pushMessageWindow(emptyMessageWindows(), split).head;
  assert.equal(cutBefore.length, MESSAGE_TEXT_MAX - 1);
  const plain = 'b'.repeat(MESSAGE_TEXT_MAX + 5);
  assert.equal(pushMessageWindow(emptyMessageWindows(), plain).head[0].length, MESSAGE_TEXT_MAX);
  assert.equal(lastMessageText({ head: [], tail: ['😀😀😀'] }, 1), '');
});

test('an empty text, or one that is not text, is kept nowhere', () => {
  const windows = emptyMessageWindows();
  for (const text of ['', null, undefined, 5, {}]) pushMessageWindow(windows, text);
  assert.deepEqual(windows, { head: [], tail: [] });
  assert.deepEqual(messageWindowsOf(['one', '', 'two']), { head: ['one', 'two'], tail: ['one', 'two'] });
});

test('a count that is not a positive number asks for one text, and the window is never more than MESSAGE_WINDOW', () => {
  const texts = Array.from({ length: MESSAGE_WINDOW + 5 }, (_, i) => `message ${i}`);
  const windows = messageWindowsOf(texts);
  const asks = (query, options) => matchesMessageWindow(windows, query, options);
  assert.equal(asks('message 0', { which: 'first' }), true);
  assert.equal(asks('message 1', { which: 'first', n: 'many' }), false, 'n that is not a number counts one');
  assert.equal(asks('message 0', { which: 'first', n: 0 }), true);
  assert.equal(asks('message 1', { which: 'first', n: 2 }), true);
  assert.equal(asks('message 24', { which: 'last' }), true, 'the default count is one');
  assert.equal(asks('message 5', { which: 'last', n: 1000 }), true);
  assert.equal(asks('message 4', { which: 'last', n: 1000 }), false, 'never beyond the window kept');
});

test('a query that is nothing matches nothing, and nothing is looked up for it', () => {
  const windows = messageWindowsOf(['hello there']);
  for (const query of [null, undefined, '', '  ', 'he']) {
    assert.equal(matchesMessageWindow(windows, query, { which: 'first' }), false, String(query));
    assert.deepEqual(sessionsMatchingMessages([{ sessionId: 's1', headTexts: '["hello there"]', tailTexts: '[]' }], query), [], String(query));
    assert.deepEqual(searchMessageWindows(query, {}, { matchSessionBodyIds: () => assert.fail('looked up'), getMessageWindows: () => assert.fail('read'), getUnindexedSessionIds: () => [] }), [], String(query));
  }
  assert.equal(indexQueryFor(null), null);
  assert.equal(indexQueryFor(undefined), null);
});
