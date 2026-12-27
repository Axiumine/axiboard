// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions whose title or messages hold some words (manage/session-text-index.ts),
// over the tables of db.ts's full-text search.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');

const { createSessionTextIndex } = require(paths.file('src/main/manage/session-text-index'));

/** The index over sessions given as { id: [title, body] }; a plan beside them is never found. */
function indexOf(sessions) {
  const db = memoryDatabase();
  db.exec("CREATE VIRTUAL TABLE search_fts USING fts5(title, body, tokenize='trigram case_sensitive 0')");
  db.exec('CREATE TABLE search_map (rowid INTEGER PRIMARY KEY, id TEXT NOT NULL, type TEXT NOT NULL, folder TEXT)');
  const add = (id, type, [title, body]) => {
    const { lastInsertRowid } = db.prepare('INSERT INTO search_map(id, type) VALUES (?, ?)').run(id, type);
    db.prepare('INSERT INTO search_fts(rowid, title, body) VALUES (?, ?, ?)').run(lastInsertRowid, title, body);
  };
  for (const [id, texts] of Object.entries(sessions)) add(id, 'session', texts);
  add('plan', 'plan', ['parser', 'the parser']);
  return createSessionTextIndex(db);
}

const ids = (hits) => hits.map((hit) => hit.id).sort();

test('a word is found in a title or in the messages, in any case, with the text around it', () => {
  const find = indexOf({ a: ['Fix the Parser', 'nothing here'], b: ['Other', `${'x'.repeat(500)} the PARSER is slow ${'y'.repeat(500)}`], c: ['Third', 'no'] });
  const hits = find({ query: 'parser', limit: 10 });
  assert.deepEqual(ids(hits), ['a', 'b']);
  assert.deepEqual(
    hits.find((hit) => hit.id === 'a'),
    { id: 'a', inTitle: true, text: '' },
  );
  const { inTitle, text } = hits.find((hit) => hit.id === 'b');
  assert.equal(inTitle, false);
  assert.ok(text.includes('the PARSER is slow') && text.length <= 400, text);
});

test('only in titles, only in some sessions, and no more than asked', () => {
  const find = indexOf({ a: ['parser one', ''], b: ['two', 'parser'], c: ['parser three', ''] });
  assert.deepEqual(ids(find({ query: 'parser', limit: 10, titleOnly: true })), ['a', 'c']);
  assert.deepEqual(ids(find({ query: 'parser', limit: 10, sessionIds: ['b', 'c', 'gone'] })), ['b', 'c']);
  assert.deepEqual(find({ query: 'parser', limit: 10, sessionIds: [] }), []);
  assert.equal(find({ query: 'parser', limit: 2 }).length, 2);
});

test('the words are text: quotes and operators find only themselves', () => {
  const find = indexOf({ a: ['x', 'say "hi" OR leave'], b: ['x', 'hi and leave'] });
  assert.deepEqual(ids(find({ query: '"hi" OR', limit: 10 })), ['a']);
  assert.deepEqual(find({ query: 'a\0b', limit: 10 }), [], 'what the index cannot read finds nothing');
});

test('accented capitals are found too, with the start of the text when the place is not', () => {
  const find = indexOf({ a: ['x', 'PERCHÉ no'] });
  const [hit] = find({ query: 'perché', limit: 10 });
  assert.deepEqual([hit.id, hit.inTitle, hit.text], ['a', false, 'PERCHÉ no']);
});
