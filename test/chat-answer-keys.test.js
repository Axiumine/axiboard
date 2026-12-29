// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// The keys that answer Claude Code's prompts from the Chat (shared/src/chat/answer-keys), as Claude Code 2.1.357 takes them.
const test = require('node:test');
const assert = require('node:assert/strict');
const { APPROVE_PLAN_KEYS, NO_ANSWER, answerKeys, changePlanKeys, isAnswered, paste, pickOption, typeKeys, writeAnswer } = require('../shared/src/chat/answer-keys.ts');

const UP = '\x1b[A';
const RIGHT = '\x1b[C';
const LEFT = '\x1b[D';
const pasted = (text) => `\x1b[200~${text}\x1b[201~`;
const question = (options, multiSelect = false) => ({
  header: '',
  text: 'Which?',
  multiSelect,
  options: Array.from({ length: options }, (_, index) => ({ label: `Option ${index}`, description: '' })),
});
const picked = (...chosen) => ({ chosen, written: '' });
const written = (text, ...chosen) => ({ chosen, written: text });

test('one question: a number picks the option, the one after the last takes a written answer', () => {
  assert.deepEqual(answerKeys([question(3)], [picked(1)]), ['2']);
  assert.deepEqual(answerKeys([question(3)], [written(' Medium ')]), ['4', pasted('Medium'), '\r']);
});

test('one question with several choices: the numbers tick, then the row that submits', () => {
  assert.deepEqual(answerKeys([question(3, true)], [picked(0, 2)]), ['1', '3', RIGHT, '\r']);
  assert.deepEqual(answerKeys([question(3, true)], [written('Onion', 0)]), ['1', UP, pasted('Onion'), '\r', '\r']);
});

test('several questions start from the first tab and end with Submit answers', () => {
  assert.deepEqual(answerKeys([question(2), question(3, true), question(2)], [picked(1), picked(1, 2), written('Other')]), [LEFT, LEFT, LEFT, '2', '2', '3', RIGHT, '3', pasted('Other'), '\r', '1']);
  assert.deepEqual(answerKeys([question(2), question(2)], [picked(0)]), [LEFT, LEFT, '1', '1']);
});

test('a plan is approved with the first choice and changed with the last one', () => {
  assert.deepEqual(APPROVE_PLAN_KEYS, ['1']);
  assert.deepEqual(changePlanKeys('Use Postgres\nnot SQLite'), [UP, pasted('Use Postgres\nnot SQLite'), '\r']);
});

test('what is written cannot end the paste nor press a key', () => {
  assert.equal(paste(' a\x1bb '), pasted('ab'));
  assert.deepEqual(changePlanKeys('a\tb\x1b[201~\r\x7f\x9bc'), [UP, pasted('a b[201~c'), '\r']);
  assert.equal(isAnswered(written(' \x1b ')), false);
});

test('picking and writing: one or the other with one choice, both where several can be', () => {
  const one = question(3);
  const many = question(3, true);
  assert.equal(isAnswered(NO_ANSWER), false);
  assert.equal(isAnswered(picked(0)), true);
  assert.equal(isAnswered(written('x')), true);
  assert.deepEqual(pickOption(one, written('x', 0), 2), picked(2));
  assert.deepEqual(writeAnswer(one, picked(2), 'x'), written('x'));
  assert.deepEqual(writeAnswer(one, picked(2), ' '), written(' ', 2));
  assert.deepEqual(pickOption(many, written('x', 2), 0), written('x', 0, 2));
  assert.deepEqual(pickOption(many, picked(0, 2), 0), picked(2));
  assert.deepEqual(writeAnswer(many, picked(2), 'x'), written('x', 2));
});

test('the keys are typed one at a time, with a pause between them', async () => {
  const done = [];
  await typeKeys(
    ['1', '2'],
    (key) => done.push(key),
    (ms) => {
      done.push(ms);
      return Promise.resolve();
    },
  );
  assert.deepEqual(done, ['1', 120, '2']);
});
