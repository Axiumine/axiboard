// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A card of the Overview around its content, and the figures in it (shared/src/overview/{card,figures}.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');

const Card = require('../shared/src/overview/card');
const Figures = require('../shared/src/overview/figures');
const { cardFit: fit, NOW, HOUR, DAY } = require('../testing/overview-rig');

const rows = (count) => Array.from({ length: count }, (_, i) => ({ key: String(i), icon: 'dot', text: `Row ${i}` }));
const readyWith = (body, extra = {}) => ({ state: 'ready', body, ...extra });
const retry = { label: 'Retry', action: { op: 'read-again', sources: ['plan'] } };
const trouble = { text: 'Could not read the plan', act: retry };
const list = readyWith({ kind: 'rows', rows: rows(9) });
const errorOver = (last, extra = {}) => ({ state: 'error', ...trouble, ...(last && { last }), ...extra });

test('what failed still has the last content there was, and says why where it is not said already', () => {
  assert.deepEqual(Card.readOf(list), { ready: list, trouble: undefined, saysWhy: false });
  const partial = { ...list, trouble };
  assert.deepEqual(Card.readOf(partial), { ready: partial, trouble, saysWhy: false });
  const over = errorOver(list, { why: 'No network.' });
  assert.deepEqual(Card.readOf(over), { ready: list, trouble: over, saysWhy: true });
  assert.equal(Card.readOf(errorOver(list)).saysWhy, false);
  for (const view of [errorOver(null), { state: 'loading' }, { state: 'empty', text: 'Nothing' }, { state: 'off', text: 'Off' }]) {
    assert.deepEqual(Card.readOf(view), { ready: null, trouble: undefined, saysWhy: false });
  }
});

test('Open goes where the view says, else where the widget says, else to its tab; one of the Overview itself has none', () => {
  const url = { op: 'open-url', url: 'https://example.com' };
  const tasks = { op: 'pick-task' };
  assert.equal(Card.opensOf({ tab: 'git', opens: tasks }, readyWith(list.body, { opens: url })), url);
  assert.equal(Card.opensOf({ tab: 'git', opens: tasks }, errorOver(readyWith(list.body, { opens: url }))), url);
  assert.equal(Card.opensOf({ tab: 'git', opens: tasks }, list), tasks);
  assert.deepEqual(Card.opensOf({ tab: 'git' }, { state: 'loading' }), { op: 'open-tab', tab: 'git' });
  assert.equal(Card.opensOf({ tab: 'overview' }, list), null);
});

test('the button of a card is there only where there is no content', () => {
  const act = { label: 'Turn on', action: { op: 'turn-on', what: 'queue' } };
  assert.equal(Card.actOf({ state: 'off', text: 'Off', act }), act);
  assert.equal(Card.actOf({ state: 'empty', text: 'Nothing', act }), act);
  assert.equal(Card.actOf(errorOver(null)), retry);
  assert.equal(Card.actOf(errorOver(list)), undefined);
  assert.equal(Card.actOf(list), undefined);
  assert.equal(Card.actOf({ state: 'loading' }), undefined);
});

test('what is not of now is told with its time, and only some of it when a part failed', () => {
  const asOf = NOW - HOUR;
  assert.equal(Card.timeText(list, NOW), '');
  assert.equal(Card.timeText({ ...list, asOf }, NOW), 'as of 13:05');
  assert.equal(Card.timeText({ ...list, asOf: NOW - DAY }, NOW), 'as of Dec 22, 14:05');
  assert.equal(Card.timeText({ ...list, asOf, trouble }, NOW), 'some as of 13:05');
  assert.equal(Card.timeText(errorOver({ ...list, asOf }), NOW), 'as of 13:05');
  assert.equal(Card.timeText({ state: 'empty', text: 'Nothing', asOf }, NOW), 'as of 13:05');
  assert.equal(Card.timeText({ state: 'loading' }, NOW), '');
});

test('under the content there is what failed, then why, then the note, while a row and the count of the others have room', () => {
  const view = errorOver({ ...list, note: 'Counting since Dec 1' }, { why: 'No network.' });
  const under = (room) => {
    const { height, note, trouble: failure, saysWhy } = Card.underOf(fit, view, { room, grows: false });
    return [height, Boolean(failure), saysWhy, Boolean(note)];
  };
  assert.deepEqual(under(52 + 24 + 18 + 24), [66, true, true, true]);
  assert.deepEqual(under(52 + 24 + 18), [42, true, true, false]);
  assert.deepEqual(under(52 + 24), [24, true, false, false]);
  assert.deepEqual(under(52), [0, false, false, false]);
  assert.deepEqual(Card.underOf(fit, { state: 'loading' }, { room: 100, grows: false }), { height: 0, note: undefined, trouble: undefined, saysWhy: false });
});

test('a list of a few bars needs only their lines, so its note finds a place', () => {
  const bars = (count, as) => readyWith({ kind: 'bars', as, bars: Array.from({ length: count }, () => ({})) }, { note: 'A note' });
  const hasNote = (view, room) => Card.underOf(fit, view, { room, grows: false }).note !== undefined;
  assert.equal(hasNote(bars(1, 'list'), 48), true);
  assert.equal(hasNote(bars(2, 'list'), 48), false);
  assert.equal(hasNote(bars(5, 'list'), 52 + 24), true);
  assert.equal(hasNote(bars(1, 'columns'), 48), false);
});

test('figures that stay are content enough, but in one column the rows under them come before the note', () => {
  const queue = readyWith({ kind: 'rows', rows: rows(4), figures: [{}], keepsFigures: true }, { note: 'Paused' });
  const under = (room, grows) => Card.underOf(fit, queue, { room, grows }).note !== undefined;
  assert.equal(under(51 + 24, false), true);
  assert.equal(under(51 + 23, false), false);
  assert.equal(under(51 + 52, false), true);
  assert.equal(under(51 + 52, true), false);
  assert.equal(under(51 + 52 + 24, true), true);
  assert.equal(under(51 + 24, true), true, 'the rows have no room anyway');
});

test('in the grid a card is as high as it was composed; in one column it is as high as what it holds', () => {
  const space = (view, h, grows) => Card.spaceOf(fit, { view, h, grows });
  const empty = { state: 'empty', text: 'Nothing' };
  assert.deepEqual(space(list, 5, false), { room: 136, layout: 'full' });
  assert.deepEqual(space(empty, 2, false), { room: 30, layout: 'low' });
  assert.deepEqual(space(empty, 5, true), { room: 136, layout: 'line' });
  assert.deepEqual(space(list, 5, true), { room: 136, layout: 'full', maxHeight: 188 });
  assert.deepEqual(space({ state: 'loading' }, 5, true), { room: 136, layout: 'full', maxHeight: 188 });
  const figures = (extra) => readyWith({ kind: 'figures', figures: [{ key: 'a', value: '1', label: 'a', ...extra }] });
  assert.deepEqual(space(figures(), 3, true), { room: Infinity, layout: 'full' });
  assert.deepEqual(space(figures({ items: [{ key: 'j', text: 'Job' }] }), 5, true), { room: 136, layout: 'full' });
  assert.deepEqual(space(figures({ items: [{ key: 'j', text: 'Job' }] }), 4, true), { room: Infinity, layout: 'full' });
  assert.deepEqual(space(figures({ items: [] }), 5, true), { room: Infinity, layout: 'full' });
});

const figure = (key, value = '7', label = 'open todos', extra = {}) => ({ key, value, label, ...extra });
const LOOK = { fonts: { value: { short: 24, long: 18, longest: 15 }, word: 12 }, widthOf: (text, size) => text.length * size * 0.6, beside: null };
const widthOf = (one) => Figures.widthOfFigure(one, LOOK);
const GAP = 10;
const placed = (figures, width, lines = 1) => Figures.placeFigures(figures, { width, lines, gap: GAP, widthOf });
const keys = (figures) => figures.map(({ key }) => key).join(' ');

test('a long value is written smaller, and a figure is as wide as its value or its word', () => {
  assert.deepEqual(
    ['12', '$1.20', '$12.40', '($39.30)', '($139.30)'].map((value) => Figures.lengthOf(figure('a', value))),
    ['short', 'short', 'long', 'long', 'longest'],
  );
  assert.equal(widthOf(figure('a', '7', 'open todos')), 72);
  assert.equal(widthOf(figure('a', '12345', 'x')), 72);
  assert.equal(Figures.widthOfFigure(figure('a', '7', 'open todos'), { ...LOOK, beside: 6 }), 93);
  assert.equal(Figures.wordsOf(figure('a', '3/7', 'phases')), '3/7 phases');
});

test('the figures that fit share the room, and what is left goes to all alike', () => {
  const three = ['a', 'b', 'c'].map((key) => figure(key));
  assert.deepEqual(placed(three, 3 * 72 + 2 * GAP + 30), { shown: three, rest: [], columns: [82, 82, 82] });
  assert.deepEqual(placed(three, 72 * 2 + GAP, 2).columns, [72, 72], 'on two lines, in two columns');
  assert.deepEqual(placed([figure('a')], 300).columns, [300]);
  assert.deepEqual(placed([], 300), { shown: [], rest: [], columns: [] });
  assert.equal(placed(three, 160, Infinity).shown.length, 3, 'a card that grows has them all');
});

test('where there is no room for all, those that matter most stay and the others are counted', () => {
  const six = ['a', 'b', 'c', 'd', 'e', 'f'].map((key) => figure(key, '7', 'open todos', ['c', 'e'].includes(key) ? { isFirst: true } : {}));
  const { shown, rest, columns } = placed(six, 4 * 72 + 3 * GAP);
  assert.equal(keys(shown), 'c e a');
  assert.equal(keys(rest), 'b d f');
  // “+3 more” needs 29 of the 288 there are: what it leaves goes to all four alike.
  assert.deepEqual(columns, [82, 82, 82, 39]);
  assert.deepEqual(Figures.moreFigure(rest), { key: 'more', value: '+3', label: 'more' });
});

test('two columns are the least, and then the widest gives the room that is missing', () => {
  const two = [figure('a', '7', 'todos'), figure('b', '7', 'pull requests open')];
  const { columns } = placed(two, 110);
  assert.equal(widthOf(two[0]), 36);
  assert.deepEqual(columns, [36, 64]);
  assert.deepEqual(placed(two, 50).columns, [20, 20]);
});

test('whatever the figures and the width, each is shown or counted and the columns fit', () => {
  const words = ['open', 'phases', 'pull requests', 'checks failed', 'cost · week'];
  for (let count = 1; count <= 9; count++) {
    const figures = Array.from({ length: count }, (_, i) => figure(String(i), '9'.repeat(1 + ((i * 3) % 9)), words[i % words.length], i % 4 === 3 ? { isFirst: true } : {}));
    for (let width = 60; width < 900; width += 35) {
      for (const lines of [1, 2, 3]) {
        const { shown, rest, columns } = placed(figures, width, lines);
        assert.equal(new Set([...shown, ...rest]).size, count);
        assert.ok(columns.reduce((sum, column) => sum + column + GAP, -GAP) <= width, `${count} figures in ${width}`);
        assert.ok(shown.length + (rest.length ? 1 : 0) <= columns.length * lines);
      }
    }
  }
});

test('the names under the figures are there from five rows on, as many whole lines as have room', () => {
  const board = Array.from({ length: 7 }, (_, i) => figure(String(i), '2', 'building', { items: [{ key: 'j', text: 'A job' }] }));
  const place = (width, h, figures = board) => Figures.placeItems(fit, figures, { width, height: fit.roomOf(h), gap: GAP, widthOf });
  assert.equal(place(566, 4), null);
  assert.deepEqual(place(566, 5), { columns: 7, lines: 3 });
  assert.deepEqual(place(566, 8), { columns: 7, lines: 7 });
  assert.deepEqual(place(280, 8), { columns: 3, lines: 1 });
  assert.deepEqual(place(30, 8), null, 'in one column there is no line for them');
  assert.equal(place(566, 8, [figure('a')]), null);
  assert.equal(place(566, 8, [figure('a', '0', 'x', { items: [] })]), null);
  assert.equal(Figures.placeItems(fit, board, { width: 566, height: Infinity, gap: GAP, widthOf }), null);
});
