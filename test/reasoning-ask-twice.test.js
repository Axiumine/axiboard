// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A question whose answer the app has to read: one that cannot be used is asked
// for once more, with what was wrong with it, and never a third time.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { askTwice } = require(srcPaths.file('src/main/reasoning/ask-twice'));
const { whyNoPictures } = require(srcPaths.file('src/main/reasoning/pictures'));
const { Refusal, refuse } = require(srcPaths.file('session-control-messages'));

const asking = { who: { provider: 'claude', model: '', effort: '' }, signal: new AbortController().signal, sent: () => {} };
const question = { system: 's', user: 'Where?', schema: { type: 'object' }, images: [Buffer.from('p')], maxTokens: 9 };
/** Reads a number; the thinker gives `answers`, one at a time. */
const ask = async (answers, read = (answer) => (answer === '7' ? 7 : refuse(`"${answer}" is no number.`))) => {
  const asked = [];
  const is = await askTwice(
    {
      ask: async (what, how) => {
        asked.push([what, how]);
        return answers.shift();
      },
    },
    { ...question, read },
    asking,
  ).catch((err) => err);
  return { is, asked };
};

test('an answer that can be read is asked for once', async () => {
  const { is, asked } = await ask(['7']);
  assert.deepEqual([is, asked], [7, [[question, asking]]]);
});

test('one that cannot is asked for once more, with what was wrong', async () => {
  const { is, asked } = await ask(['x', '7']);
  assert.equal(is, 7);
  assert.deepEqual(asked[1][0], { ...question, user: 'Where?\n\nYour last answer could not be used: "x" is no number. Answer again, with one JSON object that follows the schema.' });
  const never = await ask(['x', 'y', '7']);
  assert.ok(never.is instanceof Refusal);
  assert.deepEqual([never.is.message, never.asked.length], ['Claude Code answered twice with something that cannot be used, so it stopped. "y" is no number.', 2]);
});

test('a bug is no wrong answer', async () => {
  const { is, asked } = await ask(['7'], () => {
    throw new TypeError('no');
  });
  assert.deepEqual([is instanceof TypeError, asked.length], [true, 1]);
});

test('who may be given a picture', () => {
  const why = (provider, model = '') => whyNoPictures({ provider, model }, 'Choose another.');
  assert.deepEqual([why('claude'), why('local', 'small')], ['', '']);
  assert.match(why('local'), /no local model/);
  assert.match(why('codex'), /^Codex can read a picture only from a file, and Axiboard never saves what your screen shows\. Choose another\.$/);
  assert.match(why('opencode'), /^OpenCode can read/);
});
