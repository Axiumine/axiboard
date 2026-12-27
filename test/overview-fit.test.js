// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a card of the Overview has room for (shared/src/overview/{fit,content}.ts): whole rows and how many more there
// are, the lines of a detail, what gives way first, and the texts of bars. With the sizes of the desktop's cards.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { rowsThatFit } = require('../shared/src/overview/fit');
const Content = require('../shared/src/overview/content');
const { cardFit: fit } = require('../testing/overview-rig');

const { row: ROW, tall: TALL, more: MORE, under: UNDER } = fit.heights;
const plain = (key, extra = {}) => ({ key: String(key), icon: 'dot', text: `Row ${key}`, ...extra });
const many = (count, extra) => Array.from({ length: count }, (_, i) => plain(i, extra));
const heightOf = (row) => (Content.isTall(row) ? TALL : ROW);
const place = (rows, room, total = rows.filter((row) => !row.isHeading).length) => Content.placeRows(fit, rows, { room, total, heightOf });
const shown = (rows, room, total) => {
  const { from, count } = place(rows, room, total);
  return rows
    .slice(from, from + count)
    .map(({ key }) => key)
    .join(' ');
};

test('the room of a card is what its rows give without its borders, its head and its foot', () => {
  assert.deepEqual([2, 3, 4, 8].map(fit.heightOf), [68, 108, 148, 308]);
  assert.deepEqual([2, 3, 4, 8].map(fit.roomOf), [30, 56, 96, 256]);
  assert.deepEqual([1, 2, 3].map(fit.isLow), [true, true, false]);
  assert.deepEqual([429, 430].map(fit.isNarrow), [true, false]);
  assert.deepEqual([42, 43].map(fit.isInline), [true, false]);
  assert.deepEqual([10, 93, 94, 145].map(fit.linesOfFigures), [1, 1, 2, 3]);
  assert.equal(fit.least, ROW + MORE);
});

test('only whole rows fit', () => {
  assert.deepEqual(
    [0, 27, 28, 55, 56, 500].map((height) => rowsThatFit(height, [28, 28, 28])),
    [0, 0, 1, 1, 2, 3],
  );
  assert.equal(rowsThatFit(10, []), 0);
});

test('where all the rows do not fit, the line of how many more has its place', () => {
  const rows = [ROW, ROW, ROW, ROW];
  assert.deepEqual(fit.fitRows(4 * ROW, rows), { from: 0, count: 4, more: 0 });
  assert.deepEqual(fit.fitRows(4 * ROW - 1, rows), { from: 0, count: 3, more: 1 });
  assert.deepEqual(fit.fitRows(4 * ROW, rows, { total: 12 }), { from: 0, count: 3, more: 9 });
  assert.deepEqual(fit.fitRows(20, rows), { from: 0, count: 0, more: 4 });
  assert.deepEqual(fit.fitRows(100, []), { from: 0, count: 0, more: 0 });
});

test('what is done gives way to what is still to do, the last of it last', () => {
  const rows = Array.from({ length: 6 }, () => ROW);
  const room = 2 * ROW + MORE;
  assert.deepEqual(fit.fitRows(room, rows, { done: 3 }), { from: 3, count: 2, more: 4 });
  // The list ends before: the last that is done keeps its place rather than leaving a hole.
  assert.deepEqual(fit.fitRows(room, rows, { done: 6 }), { from: 4, count: 2, more: 4 });
  assert.deepEqual(fit.fitRows(6 * ROW, rows, { done: 3 }), { from: 0, count: 6, more: 0 });
});

test('whatever the rows and the room, nothing is cut and every row is shown or counted', () => {
  const kinds = [{}, { detail: 'short', lines: 1 }, { detail: 'x'.repeat(200), lines: 4 }, { detail: 'with a button', buttons: [{}] }, { state: 'done' }, { isHeading: true }];
  let seed = 11;
  const random = (below) => {
    seed = (seed * 48271) % 2147483647;
    return seed % below;
  };
  for (let i = 0; i < 2000; i++) {
    const rows = Array.from({ length: random(12) }, (_, key) => plain(key, kinds[random(kinds.length)]));
    // A heading always has something under it.
    const list = rows.filter((row, index) => !row.isHeading || (rows[index + 1] && !rows[index + 1].isHeading));
    const total = list.filter((row) => !row.isHeading).length + random(3);
    const room = random(300);
    const placed = place(list, room, total);
    const visible = list.slice(placed.from, placed.from + placed.count);
    const height = visible.reduce((sum, row) => sum + (placed.allShort ? ROW : heightOf(row) + (Content.linesOf(row, placed.lines) - 1) * UNDER), 0);
    const note = `${JSON.stringify(list)} in ${room}`;
    assert.ok(height + (placed.more ? MORE : 0) <= room || visible.length === 0, `cut: ${note}`);
    const rowsShown = visible.filter((row) => !row.isHeading).length;
    if (visible.length) assert.equal(rowsShown + placed.more, total, `not counted: ${note}`);
    if (placed.more) assert.ok(!visible.at(-1)?.isHeading, `a heading at the end: ${note}`);
  }
});

test('a detail goes under the text only where no row goes out of sight for it', () => {
  const rows = many(3, { detail: 'why', lines: 1 });
  assert.deepEqual(place(rows, 3 * TALL), { from: 0, count: 3, more: 0, allShort: false, lines: 1 });
  assert.deepEqual(place(rows, 3 * ROW), { from: 0, count: 3, more: 0, allShort: true, lines: 1 });
  // A row with a button stays as high as it is: there is no room for the button beside its text.
  assert.deepEqual(place(many(3, { detail: 'why', lines: 1, buttons: [{}] }), 3 * ROW), { from: 0, count: 1, more: 2, allShort: false, lines: 1 });
  assert.equal(place(rows, 3 * TALL - 1).allShort, true);
});

test('a row with buttons keeps them, though fewer rows are in sight', () => {
  const rows = many(3, { detail: 'why', buttons: [{ label: 'Retry' }] });
  assert.deepEqual(place(rows, TALL + MORE), { from: 0, count: 1, more: 2, allShort: false, lines: 1 });
  // Not even one has room for its two lines.
  assert.deepEqual(place(rows, ROW + MORE), { from: 0, count: 1, more: 2, allShort: true, lines: 1 });
});

test('a text to be read has the lines that leave the same rows in sight', () => {
  const words = { detail: 'x'.repeat(38 * 5), lines: 5 };
  const rows = many(2, words);
  assert.equal(place(rows, 2 * (TALL + 4 * UNDER)).lines, 5);
  assert.equal(place(rows, 2 * (TALL + 2 * UNDER)).lines, 3);
  assert.equal(place(rows, 2 * TALL).lines, 1);
  assert.equal(Content.linesOf(plain(1, words), 3), 3);
  assert.equal(Content.linesOf(plain(1, { detail: 'one\ntwo', lines: 5 }), 5), 2);
  assert.equal(Content.linesOf(plain(1, { detail: 'x'.repeat(39), lines: 5 }), 5), 2);
  assert.equal(Content.linesOf(plain(1), 5), 1);
});

test('a heading is not counted and is never the last in sight', () => {
  const rows = [plain('shop', { isHeading: true }), plain(1), plain(2), plain('api', { isHeading: true }), plain(3)];
  assert.deepEqual(place(rows, 5 * ROW), { from: 0, count: 5, more: 0, allShort: false, lines: 1 });
  // Four lines have room: the heading of the last row would stand alone.
  assert.deepEqual([shown(rows, 4 * ROW + MORE - 1), place(rows, 4 * ROW + MORE - 1).more], ['shop 1 2', 1]);
  // One line has room: a row is worth more than its heading.
  assert.deepEqual([shown(rows, ROW + MORE), place(rows, ROW + MORE).more], ['1', 2]);
});

test('a list starts from what is still to do, ticked or said to be done', () => {
  const ticked = (done) => ({ check: { done, action: {} } });
  const items = [plain(1, ticked(true)), plain(2, ticked(true)), plain(3, ticked(false)), plain(4, ticked(true)), plain(5, ticked(false))];
  assert.equal(shown(items, 2 * ROW + MORE), '3 4');
  const phases = [plain(1, { state: '4/4 done' }), plain(2, { state: 'done' }), plain(3, { state: '1/4' }), plain(4, { state: 'undone' }), plain(5)];
  assert.equal(shown(phases, 2 * ROW + MORE), '3 4');
  assert.equal(shown(many(4, { state: 'done' }), 2 * ROW + MORE), '0 1');
});

test('without a room there are no rows, nor their count', () => {
  assert.deepEqual(place(many(3), null), { from: 0, count: 0, more: 0, allShort: true, lines: 1 });
});

test('the figures give way to the rows, then the heading, and the field last', () => {
  const body = { kind: 'rows', rows: many(5), heading: 'Phase 2', figures: [{}], addTodo: true };
  const partsIn = (height) => Content.roomIn(fit, body, height).parts;
  assert.deepEqual(partsIn(36 + 24 + 51 + 52), ['field', 'line', 'figures']);
  assert.deepEqual(partsIn(36 + 24 + 51 + 51), ['field', 'line']);
  assert.deepEqual(partsIn(36 + 24 + 51), ['field']);
  assert.deepEqual(Content.roomIn(fit, body, 60), { room: 60, parts: [], none: undefined });
});

test('where there are no rows the field stays, and the words that say so if they have room', () => {
  const body = { kind: 'rows', rows: [], none: 'No open todos', addTodo: true };
  assert.deepEqual(Content.roomIn(fit, body, 56), { room: 20, parts: ['field'], none: 'No open todos' });
  assert.deepEqual(Content.roomIn(fit, body, 55), { room: 19, parts: ['field'], none: undefined });
  assert.deepEqual(Content.roomIn(fit, { kind: 'rows', rows: [] }, 56), { room: 56, parts: [], none: undefined });
});

test('figures that stay leave the rows out where not even one has room', () => {
  const body = { kind: 'rows', rows: many(4), figures: [{}], keepsFigures: true };
  assert.deepEqual(Content.roomIn(fit, body, 51 + 52), { room: 52, parts: ['figures'], none: undefined });
  assert.deepEqual(Content.roomIn(fit, body, 51 + 51), { room: null, parts: ['figures'], none: undefined });
  // One row needs no line to count the others.
  assert.deepEqual(Content.roomIn(fit, { ...body, rows: many(1) }, 51 + 28), { room: 28, parts: ['figures'], none: undefined });
});

test('how many more there are is said, also where no row has room and where nobody counted them all', () => {
  const text = (more, shownRows, isLeast = false) => Content.moreText({ more, shown: shownRows, isLeast });
  assert.deepEqual([text(3, 2), text(1240, 1), text(1240, 0), text(3, 2, true), text(3, 0, true)], ['+3 more', '+1,240 more', '1,240 to see', 'At least 3 more', '3+ to see']);
});

test('all that a row and a bar say is in their tooltips', () => {
  assert.equal(Content.allOf(plain(1, { state: 'failed', detail: 'main', meta: '5m' })), 'Row 1 · failed · main · 5m');
  assert.equal(Content.allOf(plain(1)), 'Row 1');
  assert.equal(Content.barText({ label: 'Mon', text: '4' }), 'Mon: 4');
  assert.equal(Content.barText({ label: 'Mon', text: '4', title: 'Monday: 4 of 9' }), 'Monday: 4 of 9');
});

test('a bar takes from none to the whole of its track, whatever its share', () => {
  assert.deepEqual([0, 0.256, 1, 1.4, -2, NaN].map(Content.percentOf), ['0%', '26%', '100%', '100%', '0%', '0%']);
});

test('of the columns the tallest and the last have their text, the taller of two side by side included', () => {
  const bar = (share, second) => ({ key: 'k', label: 'l', text: '1', share, ...(second !== undefined && { second: { share: second, text: '2' } }) });
  assert.deepEqual([...Content.columnsWithText([bar(0.2), bar(0.9), bar(0.1)])], [1, 2]);
  assert.deepEqual([...Content.columnsWithText([bar(0.2, 1), bar(0.9), bar(0.1)])], [0, 2]);
  assert.deepEqual([...Content.columnsWithText([bar(0.2)])], [0]);
});

test('two columns with amounts over them need the room at their sides', () => {
  const pair = (text, second) => ({ key: 'k', label: 'l', share: 1, text, ...(second && { second: { share: 1, text: second } }) });
  assert.equal(Content.hasWideTexts([pair('$12.40', '($3)')]), true);
  assert.equal(Content.hasWideTexts([pair('12', '1,204')]), true);
  assert.equal(Content.hasWideTexts([pair('12', '3')]), false);
  assert.equal(Content.hasWideTexts([pair('$1,204.00')]), false);
});
