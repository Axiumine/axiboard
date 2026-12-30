// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/plan-migration-read.ts: the text of a tracker, of a todos file and of a plan written as text, where the other
// tests of the move leave it: closing "#"s, what ends a line inside a heading or a list item, and boxes under nothing.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const { readTracker, readTodos, readPlanSteps } = require(srcPaths.file('src/main/plan-migration-read'));

const item = (text, done = false) => ({ text, done });

test('a heading loses the "#"s that close it, only when a blank sets them apart', () => {
  const titles = (text) => readPlanSteps(text, 'x').map((phase) => [phase.text, phase.done]);
  assert.deepEqual(titles('## Closed ##  \n- a\n## C#\n- a\n## [ ] ##\n- a\n## [x]\n- a\n##  ##\n- a\n'), [
    ['Closed', null],
    ['C#', null],
    ['##', false],
    ['[x]', null],
    ['##', null],
  ]);
});

test('what ends a line inside the words of a heading or of a list item makes it neither; in the blanks before them it does not', () => {
  const read = (text) => readPlanSteps(`## Phase\n- first\n${text}`, 'x').map((phase) => [phase.text, phase.items.map((i) => i.text)]);
  assert.deepEqual(read('## two\u2028lines\n- after\n'), [['Phase', ['first', 'after']]]);
  assert.deepEqual(read('- two\u2029lines\n- [x] two\u2028lines\n'), [['Phase', ['first']]]);
  assert.deepEqual(read('## \u2028Next\n-\u2029second\n'), [
    ['Phase', ['first']],
    ['Next', ['second']],
  ]);
});

test('the title of a plan is its first level-1 heading, and names the items before the first phase', () => {
  assert.deepEqual(readPlanSteps('# One\n# Two\n- a\n', 'x'), [{ text: 'One', done: null, items: [item('a')] }]);
});

test('a box under nothing is a line left out, with phase headings and without', () => {
  assert.deepEqual(readTracker('- [ ] early\n## Phase\n- [x] late\n'), { phases: [{ text: 'Phase', done: null, items: [item('late', true)] }], notes: ['- [ ] early'] });
  assert.deepEqual(readTracker('  - [ ] early\n- [ ] top\n  - [x] under\n- [ ]\n'), { phases: [{ text: 'top', done: false, items: [item('under', true)] }], notes: ['  - [ ] early', '- [ ]'] });
});

test('a todos file gives its boxes that have words, and the other lines but its title', () => {
  assert.deepEqual(readTodos('# Todos\n\n- [ ] one\n- [ ]\nwords\n'), { todos: [item('one')], notes: ['- [ ]', 'words'] });
});
