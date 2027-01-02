// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The texts of files in the Overview (shared/src/overview/{plain-text,brief-text,memory-text}.ts): the brief without
// the block of the app, the latest entries of memory.md without the superseded ones, and what others wrote on one line.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { blocksOf, cutTo, itemText, oneLine } = require('../shared/src/overview/plain-text');
const { briefLines } = require('../shared/src/overview/brief-text');
const { memoryEntries } = require('../shared/src/overview/memory-text');

const texts = (markdown) => blocksOf(markdown).map(({ kind, text }) => `${kind}: ${text}`);

test('a text becomes headings, items and paragraphs, and what only draws is left out', () => {
  assert.deepEqual(texts(['# The shop #', '', 'It sells', 'books.', '', '---', '- one', '  that goes on', '* [x] two', '12) three', '<!-- a note', 'of mine -->', '| a | b |', '|---|---|', '| 1 | 2 |', '> said', '> more'].join('\n')), [
    'heading: The shop',
    'text: It sells books.',
    'item: one that goes on',
    'item: two',
    'item: three',
    'text: a · b',
    'text: 1 · 2',
    'text: said',
    'text: more',
  ]);
  assert.deepEqual(
    blocksOf('### Deep').map(({ level }) => level),
    [3],
  );
  assert.deepEqual(
    blocksOf('Title\n=====\nText').map(({ text }) => text),
    ['Title', 'Text'],
  );
});

test('the marks of a text go, and the names of code keep theirs', () => {
  assert.deepEqual(texts('Use **`npm ci`**, not *npm i*, in [the shop](https://example.com/a) for ~~old~~ snake_case_name and _this_.'), ['text: Use npm ci, not npm i, in the shop for old snake_case_name and this.']);
  assert.deepEqual(texts('![a picture](x.png) here'), ['text: a picture here']);
  assert.deepEqual(texts('![](logo.png)'), [], 'a picture without words');
});

test('a piece of code keeps its lines, and is no part of the text around it', () => {
  assert.deepEqual(texts('Run:\n```sh\nnpm ci\n\n  # not a title\n```\nThen go on.\n~~~\n- no item\n~~~'), ['text: Run:', 'text: npm ci', 'text:   # not a title', 'text: Then go on.', 'text: - no item']);
});

test('a long text ends after a whole word, and never within a letter of two', () => {
  assert.equal(cutTo('one two three', 13), 'one two three');
  assert.equal(cutTo('one two three', 12), 'one two…');
  assert.equal(cutTo('one twothreefour', 12), 'one twothre…');
  assert.equal(cutTo('ab\u{1F4DA}cdef', 4), 'ab…');
  assert.equal(itemText('- [ ] a thing'), 'a thing');
});

test('what somebody else wrote takes one line, without what hides or turns it around', () => {
  assert.equal(oneLine('  Fix\n\tthe\u202Ecart\u200B\u0007 now  '), 'Fix the cart now');
  // A sequence for a terminal goes whole: nothing of it is left to be read as words.
  assert.equal(oneLine('a\u001b[2J\u001b[H \u001b]0;TITLE\u0007b \u001b]52;c;UFdO\u001b\\c \u009b31md\u001bc'), 'a b c d');
  assert.equal(oneLine('x '.repeat(300)).length <= 200, true);
});

test('the brief is shown without the block the app writes, headings strong and items with their sign', () => {
  const brief = '# Shop\nSells books.\n<!-- axiboard:managed -->\n## Rules\n- Never\n<!-- /axiboard:managed -->\n- [ ] Keep it small\n';
  assert.deepEqual(briefLines(brief), [{ text: 'Shop', strong: true }, { text: 'Sells books.' }, { text: '• Keep it small' }]);
  assert.deepEqual(briefLines('<!-- axiboard:managed -->\n# Only this\n<!-- /axiboard:managed -->'), []);
  // A block that never ends hides nothing of what follows, and one that starts again is the last one.
  assert.deepEqual(briefLines('<!-- axiboard:managed -->\nMine'), [{ text: 'Mine' }]);
  assert.deepEqual(briefLines('<!-- axiboard:managed -->\nMine\n<!-- axiboard:managed -->\nIts own\n<!-- /axiboard:managed -->'), [{ text: 'Mine' }]);
});

test('no more of the brief is kept than the tallest card shows', () => {
  assert.equal(briefLines(Array.from({ length: 90 }, (_, i) => `- item ${i}`).join('\n')).length, 40);
  assert.ok(briefLines('word '.repeat(400))[0].text.length <= 600);
});

const titles = (markdown, most = 10) => memoryEntries(markdown, most).map(({ title }) => title);

test('the entries of the memory are the latest first, whichever end the file grows at', () => {
  const top = '# Memory\nWhat was decided.\n## 2026-12-20: Queue\nOn.\n## 2026-12-10: Theme\nDark.\n## 2026-11-02: Start\nGo.';
  const end = '## 2026-11-02: Start\nGo.\n## 2026-12-10: Theme\nDark.\n## 2026-12-20: Queue\nOn.';
  const wanted = ['2026-12-20: Queue', '2026-12-10: Theme', '2026-11-02: Start'];
  assert.deepEqual(titles(top), wanted);
  assert.deepEqual(titles(end), wanted);
  assert.deepEqual(titles(end, 2), wanted.slice(0, 2));
  assert.deepEqual(memoryEntries(top, 1), [{ title: '2026-12-20: Queue', text: 'On.' }]);
});

test('with no day in it a file grows at its end, and what has no day comes after what has one', () => {
  assert.deepEqual(titles('## One\na\n## Two\nb\n## Three\nc'), ['Three', 'Two', 'One']);
  assert.deepEqual(titles('## One\na\n## 2026-12-10 Two\nb\n## Three\nc'), ['2026-12-10 Two', 'Three', 'One']);
  assert.deepEqual(titles('## 2026-12-10 First\na\n## 2026-12-10 Second\nb'), ['2026-12-10 Second', '2026-12-10 First']);
});

test('a day is read however it is written, but not where nobody can tell it from the month', () => {
  const days = ['On 3 December 2026', 'On December 4th, 2026', 'On 5th Dec. 2026', 'On 2026/12/06', 'On 07/12/2026', 'On May 1, 2027'];
  assert.deepEqual(titles(days.map((day) => `- ${day}`).join('\n')), ['On May 1, 2027', 'On 2026/12/06', 'On 5th Dec. 2026', 'On December 4th, 2026', 'On 3 December 2026', 'On 07/12/2026']);
});

test('what is superseded is left out, wherever it says so, and a sentence with the word in it is not', () => {
  const markdown = [
    '## 2026-12-01 ~~Use the old queue~~',
    'It was so.',
    '## 2026-12-02 (superseded) Blue',
    'No.',
    '## 2026-12-03 Green',
    '**Superseded** by the next one.',
    '## 2026-12-04 Kept',
    'The old one was superseded by this.',
    '## ~~2026-12-05 Struck~~',
    'No.',
    '## 2026-12-06 All gone',
    '- ~~one~~',
    '- superseded: two',
    '## 2026-12-07 Some gone',
    '- ~~one~~',
    '- two',
  ].join('\n');
  assert.deepEqual(memoryEntries(markdown, 10), [
    { title: '2026-12-07 Some gone', text: 'two' },
    { title: '2026-12-04 Kept', text: 'The old one was superseded by this.' },
    { title: '2026-12-01 Use the old queue', text: 'It was so.' },
  ]);
});

test('a heading that only holds others is no entry, and gives them its day and that it is superseded', () => {
  assert.deepEqual(titles('# Memory\n## 2026-12-10\n### Queue\nOn.\n### Theme\nDark.\n## 2026-12-01\n### Start\nGo.'), ['Queue', 'Theme', 'Start']);
  assert.deepEqual(titles('# Memory\n## Old (superseded)\n### Queue\nOn.\n## New\n### Theme\nDark.'), ['Theme']);
  // A title with a dated line under it is an entry; with other words it only says what the file is.
  assert.deepEqual(titles('# Decisions\n- 2026-12-01 one\n## Later\nb'), ['Decisions', 'Later']);
  assert.deepEqual(titles('# Decisions\nThe ones that hold.\n## Later\nb'), ['Later']);
  assert.deepEqual(titles('Before any title.\n# Decisions\nOne.'), ['Decisions']);
  assert.deepEqual(titles('## One\na\n# Two\nb'), ['Two', 'One']);
});

test('under a heading without a day the latest line is the one to show', () => {
  assert.deepEqual(memoryEntries('## Queue\n- 2026-12-01: on\n- 2026-12-09: off\n- a word', 5), [{ title: 'Queue', text: '2026-12-09: off' }]);
  assert.deepEqual(memoryEntries('## Queue', 5), [{ title: 'Queue', text: '' }]);
});

test('without headings every paragraph and every item is an entry; an empty file has none', () => {
  assert.deepEqual(memoryEntries('2026-12-01 one\n\n2026-12-02 two\n\n~~2026-12-03 three~~', 5), [
    { title: '2026-12-02 two', text: '' },
    { title: '2026-12-01 one', text: '' },
  ]);
  assert.deepEqual(memoryEntries('', 5), []);
});
