// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the engine publishes (src/main/factory/engine-text.ts): titles without emoji in 100 characters, and excerpts of agent
// text without the paths of this computer, in 300 characters; and the guard that waits (engine-guard.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { cleanTitle, publicList, publicText, questionComment } = require(paths.file('src/main/factory/engine-text'));
const { alive, pause } = require(paths.file('src/main/factory/engine-guard'));
const { Abandoned } = require(paths.file('src/main/factory/engine-core'));

test('a title loses its emoji, with the joiners, the skin tones, the flags and the keycaps, and keeps one line', () => {
  assert.equal(cleanTitle('\u2728 Fix the calendar reminder'), 'Fix the calendar reminder');
  assert.equal(cleanTitle('Add \u{1F469}\u200D\u{1F4BB} filters \u{1F44D}\u{1F3FD} \u{1F1EE}\u{1F1F9} 1\uFE0F\u20E3'), 'Add filters 1');
  assert.equal(cleanTitle('  two\n lines\t here '), 'two lines here');
  assert.equal(cleanTitle('\u{1F680}'), '');
  assert.equal(cleanTitle('Version 2 #3 (c) 100%'), 'Version 2 #3 (c) 100%');
});

test('a title is cut at 100 characters with an ellipsis, by characters and not by code units', () => {
  const title = cleanTitle('word '.repeat(40));
  assert.equal([...title].length, 100);
  assert.ok(title.endsWith('\u2026'));
  assert.equal(cleanTitle('a'.repeat(100)), 'a'.repeat(100));
  const wide = cleanTitle('\u00e8'.repeat(150));
  assert.equal([...wide].length, 100);
});

test('an excerpt loses the absolute paths of the computer, and keeps relative paths, urls and words with a slash', () => {
  const text = 'See /Users/me/work/app/src/a.ts:12 and ~/notes/todo and C:\\Users\\me\\app\\x.ts, but src/main/a.ts, https://example.test/pull/7 and and/or stay.';
  assert.equal(publicText(text), 'See [path] and [path] and [path], but src/main/a.ts, https://example.test/pull/7 and and/or stay.');
  assert.equal(publicText('(/tmp/x/y) "/var/log/z"'), '([path]) "[path]"');
  assert.equal(publicText('Run /btw now'), 'Run /btw now');
});

test('an excerpt is lines of single spaces with no control characters, and nothing when it is empty', () => {
  assert.equal(publicText('  one   two\t three \n\n  next\u0007 line \x1b[0m  \n'), 'one two three\nnext line [0m');
  assert.equal(publicText(' \n \t '), '');
  assert.equal(publicText(''), '');
});

test('an excerpt is at most 300 characters, the last an ellipsis', () => {
  const long = publicText('x'.repeat(500));
  assert.equal([...long].length, 300);
  assert.ok(long.endsWith('\u2026'));
  assert.equal(publicText('y'.repeat(300)), 'y'.repeat(300));
});

test('an excerpt is cut at the end of a sentence, or else after a whole word, never inside a word', () => {
  const sentence = 'Add the multiply function to the calculator module. ';
  const text = sentence.repeat(7);
  const cutAtSentence = publicText(text);
  assert.ok(cutAtSentence.endsWith('module.\u2026'), cutAtSentence);
  assert.ok([...cutAtSentence].length <= 300);
  const words = publicText(`${'alpha beta gamma '.repeat(30)}`);
  assert.ok([...words].length <= 300);
  assert.match(words, /(alpha|beta|gamma)\u2026$/);
  assert.equal(
    words
      .replace(/\u2026$/, '')
      .split(' ')
      .every((word) => ['alpha', 'beta', 'gamma'].includes(word)),
    true,
  );
  const early = `Short start. ${'word '.repeat(80)}`;
  assert.match(publicText(early), /word\u2026$/, 'a sentence end in the first half does not shorten the excerpt');
  assert.ok([...publicText(early)].length > 250);
  const boundary = `${'a'.repeat(298)} tail`;
  assert.equal(publicText(boundary), `${'a'.repeat(298)}\u2026`, 'the window ends exactly where a word ends');
  assert.equal(publicText('z'.repeat(400)), `${'z'.repeat(299)}\u2026`, 'one word longer than the excerpt is cut inside');
  assert.equal(publicText(`${'b'.repeat(299)}${' c'.repeat(30)}`).startsWith('b'), true);
});

test('an excerpt that says an assistant wrote something is dropped whole', () => {
  assert.equal(publicText('Written by Claude, generated with care'), '');
  assert.equal(publicText('A plain sentence.'), 'A plain sentence.');
});

test('alive lets a run that nobody stopped go on and throws for one that was stopped', () => {
  const ctx = { epochs: new Map([['k', 2]]) };
  alive({ ctx, key: 'k', epoch: 2 });
  assert.throws(() => alive({ ctx, key: 'k', epoch: 1 }), Abandoned);
  alive({ ctx: { epochs: new Map() }, key: 'other', epoch: 0 });
});

test('pause resolves after the time given', async () => {
  const before = Date.now();
  await pause(5);
  assert.ok(Date.now() - before >= 3);
});

test('a list keeps the items that fit whole in 300 characters (two of these), skips empty ones and ones that name an assistant, and cuts only a first item that is too long', () => {
  const item = (n) => `- Item ${n} ${'word '.repeat(20)}`.trim();
  assert.equal(publicList([item(1), '  ', 'Written by Claude', item(2), item(3), item(4), item(5)]), [item(1), item(2)].join('\n'));
  assert.equal(publicList([]), '');
  const [cut] = publicList(['long '.repeat(100)]).split('\n');
  assert.ok(cut.endsWith('\u2026') && [...cut].length <= 300);
});

test('the question comment is a fixed sentence and the question as an excerpt, or a fixed ask when nothing may go out', () => {
  assert.equal(questionComment('Is /Users/me/a.ts the file?'), 'More information is needed before this can be built:\n\nIs [path] the file?');
  assert.equal(questionComment(''), 'More information is needed before this can be built. Could you add details?');
});
