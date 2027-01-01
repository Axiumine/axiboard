// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The parts of the panes with nothing on screen: where they go, how a border moves, the saved layouts, the commands.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TileNode, TileSplit } from '@axiboard/shared/tile-layout-types';
import { createDialogHost } from '../../src/ui/dialog-store';
import { askWay, paneCommands, type PaneControls, type Room, type SplitDirection } from '../../src/ui/pane-commands';
import { draggedRatio, evened, nudged, paneRects, siblingsOf, splitFits, usualSide } from '../../src/ui/pane-geometry';
import { layoutsIn } from '../../src/ui/pane-layouts';
import { createPreferences } from '../../src/ui/preferences';

const leaf = (session: string): TileNode => ({ session });
const row = (a: TileNode, b: TileNode): TileSplit => ({ split: 'row', ratio: 0.5, a, b });
const col = (a: TileNode, b: TileNode): TileSplit => ({ split: 'col', ratio: 0.5, a, b });

const AREA = { x: 0, y: 0, width: 81, height: 21 };
const TREE = row(leaf('a'), col(leaf('b'), leaf('c')));

test('panes are whole cells with a line of one cell between two', () => {
  const { panes, dividers } = paneRects(TREE, AREA);
  assert.deepEqual(panes, [
    { session: 'a', rect: { x: 0, y: 0, width: 40, height: 21 } },
    { session: 'b', rect: { x: 41, y: 0, width: 40, height: 10 } },
    { session: 'c', rect: { x: 41, y: 11, width: 40, height: 10 } },
  ]);
  assert.deepEqual(
    dividers.map(({ path, upright, line }) => [path.join(''), upright, line]),
    [
      ['', true, { x: 40, y: 0, width: 1, height: 21 }],
      ['b', false, { x: 41, y: 10, width: 40, height: 1 }],
    ],
  );
  assert.deepEqual(
    paneRects(row({ cards: true }, leaf('a')), AREA).panes.map((pane) => pane.session),
    ['a'],
  );
});

const shares = (tree: TileNode | null): number[] => (tree && 'split' in tree ? [tree.ratio, ...shares(tree.a), ...shares(tree.b)] : []);
const rounded = (tree: TileNode | null): number[] => shares(tree).map((share) => Math.round(share * 100));

test('a key moves the nearest border that goes its way', () => {
  assert.deepEqual(rounded(nudged(TREE, 'a', 'right')), [55, 50]);
  assert.deepEqual(rounded(nudged(TREE, 'c', 'left')), [45, 50]);
  assert.deepEqual(rounded(nudged(TREE, 'c', 'up')), [50, 45]);
  assert.deepEqual(rounded(nudged(TREE, 'b', 'down')), [50, 55]);
  assert.equal(nudged(TREE, 'a', 'down'), TREE);
  assert.equal(nudged(TREE, 'nobody', 'left'), TREE);
});

test('a dragged line gives the share of its split, and a pane that goes leaves its sibling in front', () => {
  const [upright, level] = paneRects(TREE, AREA).dividers;
  assert.ok(upright && level);
  assert.equal(draggedRatio(upright, 27, 0), 27 / 80);
  assert.equal(draggedRatio(level, 0, 7), 7 / 20);
  // The line ends up in the cell the mouse is in, on the far side too.
  const pair = row(leaf('a'), leaf('b'));
  for (const x of [20, 40, 60]) assert.equal(paneRects({ ...pair, ratio: draggedRatio(upright, x, 0) }, AREA).dividers[0]?.line.x, x);
  assert.deepEqual(siblingsOf(leaf('a'), 'a'), []);
  assert.deepEqual(siblingsOf(TREE, 'a'), ['b', 'c']);
  assert.deepEqual(siblingsOf(TREE, 'b'), ['c']);
  assert.deepEqual(siblingsOf(TREE, 'c'), ['b']);
  assert.deepEqual(siblingsOf(row(col(leaf('a'), leaf('b')), leaf('c')), 'c'), ['a', 'b']);
  assert.deepEqual(siblingsOf(TREE, 'nobody'), []);
});

test('layouts are kept in the preferences, and what is there instead of them counts as none', () => {
  const preferences = createPreferences(null);
  layoutsIn(preferences).set('one', row(leaf('a'), leaf('b')));
  assert.equal(layoutsIn(preferences).layoutOf('b')?.id, 'one');
  preferences.kept.set(() => ({ 'panes.layouts': 7 }));
  assert.equal(layoutsIn(preferences).layoutOf('b'), null);
});

test('with one pane there is only the splitting', () => {
  const done: string[] = [];
  const controls: PaneControls = {
    split: (direction) => done.push(`split ${direction}`),
    close: () => done.push('close'),
    maximize: () => done.push('maximize'),
    focus: (side) => done.push(`focus ${side}`),
    resize: (side) => done.push(`resize ${side}`),
    add: () => done.push('add'),
    even: () => done.push('even'),
  };
  assert.deepEqual(
    paneCommands(controls, 1).map((command) => command.id),
    ['split-right', 'split-down', 'add-to-split'],
  );
  const all = paneCommands(controls, 2);
  assert.equal(all.length, 14);
  for (const command of all) command.run();
  assert.deepEqual(done, ['split right', 'split down', 'add', 'close', 'maximize', 'even', 'focus left', 'focus right', 'focus up', 'focus down', 'resize left', 'resize right', 'resize up', 'resize down']);
});

test('even sizes give each half the share of the panes it holds, and the cards leaf has its place', () => {
  const even = evened(row(leaf('a'), row(leaf('b'), leaf('c'))));
  assert.ok('split' in even && 'split' in even.b);
  assert.deepEqual([even.ratio, even.b.ratio], [1 / 3, 0.5]);
  assert.deepEqual(evened(leaf('a')), leaf('a'));
  assert.deepEqual(paneRects(row(leaf('a'), { cards: true }), AREA).cards, paneRects(row(leaf('a'), leaf('b')), AREA).panes[1]?.rect);
  assert.equal(paneRects(row(leaf('a'), leaf('b')), AREA).cards, null);
});

test('a split fits where both halves can hold a terminal, and one with no way of its own goes across the one over it', () => {
  const least = { width: 20, height: 6 };
  const fits = (side: SplitDirection, width: number, height: number): boolean => splitFits(leaf('a'), 'a', side, { room: { width, height }, least });
  assert.deepEqual([fits('right', 41, 6), fits('right', 40, 6), fits('right', 41, 5)], [true, false, false]);
  assert.deepEqual([fits('down', 20, 13), fits('down', 20, 12), fits('down', 19, 13)], [true, false, false]);
  // Nothing is refused of a board not measured yet, nor of a session the layout does not hold.
  assert.equal(fits('right', 0, 0), true);
  assert.equal(splitFits(leaf('a'), 'b', 'right', { room: { width: 10, height: 10 }, least }), true);
  // The pane asked about is its own half of the board.
  assert.equal(splitFits(row(leaf('a'), leaf('b')), 'b', 'right', { room: { width: 81, height: 21 }, least }), false);
  assert.deepEqual([usualSide(leaf('a'), 'a'), usualSide(row(leaf('a'), leaf('b')), 'b'), usualSide(col(leaf('a'), leaf('b')), 'a')], ['right', 'down', 'right']);
});

test('where there is no room as asked, no small pane is made: what fits is offered', async () => {
  const host = createDialogHost();
  const asked = () => {
    const [one] = host.asked.get();
    assert.ok(one?.kind === 'pick');
    return one;
  };
  const room = (...fitting: SplitDirection[]): Room => ({ fits: (side) => fitting.includes(side), needs: '20×5' });
  const offered = () => [asked().title, asked().choices.map((choice) => choice.id)];
  assert.equal(await askWay(host.dialogs, 'right', room('right')), 'right');
  const turned = askWay(host.dialogs, 'right', room('down'));
  assert.deepEqual(offered(), ['No room on the right for 20×5', ['down', 'maximized']]);
  asked().answer('down');
  assert.equal(await turned, 'down');
  const alone = askWay(host.dialogs, 'down', room());
  assert.deepEqual(offered(), ['No room below for 20×5', ['maximized']]);
  asked().answer('maximized');
  assert.equal(await alone, 'maximized');
  const left = askWay(host.dialogs, 'down', room('right'));
  assert.deepEqual(offered(), ['No room below for 20×5', ['right', 'maximized']]);
  asked().answer(null);
  assert.equal(await left, null);
});
