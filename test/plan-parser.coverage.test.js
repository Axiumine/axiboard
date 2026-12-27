// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The TypeScript source of plan-parser, loaded as it is (the other tests run its classic copy).
const test = require('node:test');
const assert = require('node:assert/strict');

const { CHECKBOX_RE, HEADING_RE, parsePlan, parseTodos, toggleLine, setLineText, appendItem, tickedTexts } = require('../shared/src/plan-parser.ts');

const TRACKER = '# Plan\n\n## [x] One\n- [ ] a\n\n## Two\n- [x] b\n- [X] c\n  - [ ] nested\n\n## [ ] Three\n- [x] d\n\n## Four\n';

test('parsePlan reads level-2 headings as phases, with their ticks and the next open one', () => {
  const plan = parsePlan(TRACKER);
  assert.deepEqual(
    plan.phases.map((p) => [p.title, p.line, p.headingDone, p.ticked, p.items.length, p.done]),
    [
      ['One', 2, true, 0, 1, true],
      ['Two', 5, null, 2, 3, false],
      ['Three', 10, false, 1, 1, false],
      ['Four', 13, null, 0, 0, false],
    ],
  );
  assert.equal(plan.done, 1);
  assert.equal(plan.total, 4);
  assert.equal(plan.next.title, 'Two');
});

test('a phase with items and all of them ticked is done, a heading that is not level 2 is no phase', () => {
  const plan = parsePlan('# Title\n### Deeper\n- [x] ignored before any phase\n## Done by items\n- [x] a\n- [x] b\n');
  assert.deepEqual(
    plan.phases.map((p) => [p.title, p.done]),
    [['Done by items', true]],
  );
  assert.equal(plan.next, null);
});

test('with no phase heading, each top-level item stands for a phase and nested ones do not', () => {
  const plan = parsePlan('- [x] first\n- [ ] second\n  - [ ] nested\n* [X] third\r\ntext\n');
  assert.deepEqual(
    plan.phases.map((p) => [p.title, p.done, p.single, p.headingDone, p.items.length]),
    [
      ['first', true, true, true, 0],
      ['second', false, true, false, 0],
      ['third', true, true, true, 0],
    ],
  );
  assert.equal(plan.next.title, 'second');
});

test('an empty or missing plan has no phases', () => {
  for (const content of ['', null, undefined]) assert.deepEqual(parsePlan(content), { phases: [], done: 0, total: 0, next: null });
  assert.deepEqual(parsePlan('just text\n').phases, []);
});

test('parseTodos lists the checkbox lines with their line numbers and ticks', () => {
  assert.deepEqual(parseTodos('x\n- [ ] one\n  * [x]   two  \nnot an item\n'), [
    { line: 1, text: 'one', done: false },
    { line: 2, text: 'two', done: true },
  ]);
  assert.deepEqual(parseTodos(''), []);
  assert.deepEqual(parseTodos(null), []);
});

test('toggleLine ticks and unticks an item and leaves the other lines alone', () => {
  const text = 'head\n- [ ] one\n  - [x] two\nlast';
  assert.deepEqual(toggleLine(text, 1, true), { ok: true, content: 'head\n- [x] one\n  - [x] two\nlast', text: 'one' });
  assert.deepEqual(toggleLine(text, 2, false), { ok: true, content: 'head\n- [ ] one\n  - [ ] two\nlast', text: 'two' });
});

test('a file with Windows line ends is written back with plain ones', () => {
  assert.equal(toggleLine('- [ ] a\r\n- [ ] b\r\n', 1, true).content, '- [ ] a\n- [x] b\n');
});

test('toggleLine gives a heading a checkbox, or changes the one it has', () => {
  const first = toggleLine('## Phase\n- [ ] a\n', 0, true);
  assert.deepEqual(first, { ok: true, content: '## [x] Phase\n- [ ] a\n', text: 'Phase' });
  assert.equal(toggleLine(first.content, 0, false).content, '## [ ] Phase\n- [ ] a\n');
});

test('toggleLine refuses a line that is not there or is neither an item nor a heading', () => {
  assert.deepEqual(toggleLine('plain\n', 0, true), { ok: false, content: 'plain\n', text: null });
  assert.deepEqual(toggleLine('plain\n', 7, true), { ok: false, content: 'plain\n', text: null });
  assert.deepEqual(toggleLine(null, 0, true), { ok: false, content: null, text: null });
});

test('setLineText replaces the text of a checkbox line and keeps its bullet, indent and tick', () => {
  assert.deepEqual(setLineText('- [ ] old\n  * [x] keep me\n', 1, '  new text '), {
    ok: true,
    content: '- [ ] old\n  * [x] new text\n',
    text: 'new text',
    previous: 'keep me',
  });
});

test('setLineText refuses a missing line, a line without a checkbox and an empty text', () => {
  const content = '- [ ] a\nplain\n';
  assert.deepEqual(setLineText(content, 9, 'x'), { ok: false, content, text: null });
  assert.deepEqual(setLineText(content, 1, 'x'), { ok: false, content, text: null });
  assert.deepEqual(setLineText(content, 0, '   '), { ok: false, content, text: null });
  assert.deepEqual(setLineText(content, 0, null), { ok: false, content, text: null });
  assert.deepEqual(setLineText(content, 0, undefined), { ok: false, content, text: null });
});

test('appendItem adds an item at the end, starting an empty file with a heading when it has one', () => {
  assert.equal(appendItem('- [ ] a\n', ' b '), '- [ ] a\n- [ ] b\n');
  assert.equal(appendItem('- [ ] a', 'b'), '- [ ] a\n- [ ] b\n');
  assert.equal(appendItem('', 'b', 'Todos'), '# Todos\n\n- [ ] b\n');
  assert.equal(appendItem('  \n', 'b'), '- [ ] b\n');
  assert.equal(appendItem(null, 'b', null), '- [ ] b\n');
  assert.equal(appendItem(undefined, 7), '- [ ] 7\n');
});

test('tickedTexts lists the ticked items and the ticked phase headings', () => {
  assert.deepEqual([...tickedTexts(TRACKER)].sort(), ['One', 'b', 'c', 'd']);
  assert.deepEqual([...tickedTexts('- [x] a\n- [ ] b\n')], ['a']);
  assert.deepEqual([...tickedTexts('')], []);
});

test('the line patterns are exported for the code that edits plan files itself', () => {
  assert.deepEqual('  * [X]  text'.match(CHECKBOX_RE).slice(1), ['  * [', 'X', ']  ', 'text']);
  assert.equal(CHECKBOX_RE.test('- not a box'), false);
  assert.deepEqual('## [x] Phase'.match(HEADING_RE).slice(1), ['##', ' ', 'x', 'Phase']);
  assert.deepEqual('### Plain'.match(HEADING_RE).slice(1), ['###', ' ', undefined, 'Plain']);
  assert.equal(HEADING_RE.test('#nospace'), false);
});
