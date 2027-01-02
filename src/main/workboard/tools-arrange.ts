// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An agent's "arrange", "group" and "z".
import { around, roundedBox } from '../../../shared/src/workboard/geometry';
import { flowLayout } from '../../../shared/src/workboard/layout/flow';
import { between, byOrder } from '../../../shared/src/workboard/order';
import { GAP } from '../../../shared/src/workboard/placement';
import { isWire } from '../../../shared/src/workboard/removal';
import type { BoardElement, Box, Point } from '../../../shared/src/workboard/types';
import { fail, idList, oneOf, only, type Args } from './tools-args';
import type { Draft } from './tools-draft';
import { groupBox, moveWithContents, settleFrame, topOrder } from './tools-place';

type Places = (items: readonly BoardElement[], all: Box, draft: Draft) => Map<string, Point>;

const ALIGNS: Readonly<Record<string, (box: Box, all: Box) => Point>> = {
  left: ([, y], [ax]) => [ax, y],
  right: ([, y, w], [ax, , aw]) => [ax + aw - w, y],
  center: ([, y, w], [ax, , aw]) => [ax + (aw - w) / 2, y],
  top: ([x], [, ay]) => [x, ay],
  bottom: ([x, , , h], [, ay, , ah]) => [x, ay + ah - h],
  middle: ([x, , , h], [, ay, , ah]) => [x, ay + (ah - h) / 2],
};

/** One after the other along an axis, with equal room between, inside what they took before. */
function distributed(axis: 0 | 1): Places {
  return (items, all) => {
    const sorted = items.toSorted((a, b) => a.box[axis] - b.box[axis]);
    const side = axis === 0 ? 2 : 3;
    const used = sorted.reduce((sum, { box }) => sum + box[side], 0);
    const room = sorted.length > 1 ? (all[side] - used) / (sorted.length - 1) : 0;
    const gap = room >= 0 ? room : GAP;
    let from = all[axis];
    const place = (box: Box): Point => (axis === 0 ? [from, box[1]] : [box[0], from]);
    return new Map(
      sorted.map(({ id, box }) => {
        const at = place(box);
        from += box[side] + gap;
        return [id, at];
      }),
    );
  };
}

function inGrid(columnsFor: (count: number) => number): Places {
  return (items, [x, y]) => {
    const columns = Math.max(1, columnsFor(items.length));
    const width = Math.max(...items.map(({ box }) => box[2])) + GAP;
    const height = Math.max(...items.map(({ box }) => box[3])) + GAP;
    const sorted = [...items].sort((a, b) => a.box[1] - b.box[1] || a.box[0] - b.box[0]);
    return new Map(sorted.map(({ id }, index) => [id, [x + (index % columns) * width, y + Math.floor(index / columns) * height] as Point]));
  };
}

/** By the connectors between them, from the top down. */
const asTree: Places = (items, [x, y], draft) => {
  const edges = draft
    .live()
    .filter(isWire)
    .flatMap(({ props: { from, to } }) => ('el' in from && 'el' in to ? [{ from: from.el, to: to.el }] : []));
  const ids = new Set(items.map(({ id }) => id));
  const places = flowLayout(
    items.map(({ id, box }) => ({ id, size: [box[2], box[3]] })),
    edges.filter(({ from, to }) => ids.has(from) && ids.has(to)),
  );
  return new Map([...places].map(([id, [px, py]]) => [id, [x + px, y + py] as Point]));
};

const LAYOUTS: Readonly<Record<string, Places>> = {
  grid: inGrid((count) => Math.ceil(Math.sqrt(count))),
  row: inGrid((count) => count),
  column: inGrid(() => 1),
  tree: asTree,
};

function placesFor(op: Args): Places {
  const [how, other] = (['align', 'distribute', 'layout'] as const).filter((name) => op[name] !== undefined);
  if (!how || other) return fail('arrange needs exactly one of "align", "distribute" or "layout".');
  if (how === 'distribute') return distributed(oneOf(op[how], ['x', 'y'], '"distribute"') === 'x' ? 0 : 1);
  if (how === 'layout') return LAYOUTS[oneOf(op[how], Object.keys(LAYOUTS), 'arrange "layout"')] ?? fail('Unknown layout.');
  const at = ALIGNS[oneOf(op[how], Object.keys(ALIGNS), '"align"')];
  return (items, all) => new Map(items.map(({ id, box }) => [id, at?.(box, all) ?? [box[0], box[1]]]));
}

export function arrange(draft: Draft, op: Args): void {
  only(op, ['arrange', 'align', 'distribute', 'layout'], 'arrange');
  const items = idList(op['arrange'], '"arrange"')
    .map((id) => draft.element(id))
    .filter((one) => !isWire(one));
  const all = around(items.map(({ box }) => box)) ?? fail('arrange needs elements that are not connectors.');
  for (const [id, [x, y]] of placesFor(op)(items, all, draft)) {
    const element = draft.element(id);
    moveWithContents(draft, element, roundedBox([x, y, element.box[2], element.box[3]]));
    settleFrame(draft, id);
  }
}

export function group(draft: Draft, op: Args): void {
  only(op, ['group', 'ref'], 'group');
  const ids = idList(op['group'], '"group"').map((id) => draft.element(id).id);
  if (ids.length < 2) fail('A group takes two elements at least.');
  const id = draft.freshId();
  draft.put({ id, kind: 'group', box: groupBox(draft, ids), z: topOrder(draft), props: {} }, op['ref']);
  for (const member of ids) draft.patch(member, { parent: id });
}

export function reorder(draft: Draft, op: Args): void {
  only(op, ['z', 'to'], 'z');
  const to = oneOf(op['to'], ['front', 'back'], 'z needs "to", which');
  const items = idList(op['z'], '"z"')
    .map((id) => draft.element(id))
    .sort(byOrder);
  // To the back the front one goes first, so that they keep their order among themselves.
  for (const { id } of to === 'front' ? items : items.toReversed()) {
    const others = draft
      .live()
      .filter((one) => one.id !== id)
      .sort(byOrder);
    draft.patch(id, { z: to === 'front' ? between(others.at(-1)?.z ?? '', '') : between('', others[0]?.z ?? '') });
  }
}
