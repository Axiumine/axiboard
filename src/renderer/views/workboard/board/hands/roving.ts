// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// roving.ts — going from element to element with Tab, in the order one reads them: frame by frame, from the top, from the
// left. The board is one stop of the page's Tab; past its ends the focus leaves it.
import { unitOf } from '../../../../../../shared/src/workboard/members';
import type { BoardElement } from '../../../../../../shared/src/workboard/types';
import type { Kit } from '../kit';
import { select } from '../session/select';

const ROW = 24;

function reading(kit: Kit): BoardElement[] {
  const { doc } = kit.store;
  const at = (id: string): readonly number[] => doc.boxOf(id) ?? [0, 0];
  const place = (element: BoardElement): number[] => {
    const frame = element.kind === 'frame' ? element.id : element.frame;
    const [fx = 0, fy = 0] = frame ? at(frame) : at(element.id);
    const [x = 0, y = 0] = at(element.id);
    return [Math.round(fy / ROW), fx, element.kind === 'frame' ? 0 : 1, Math.round(y / ROW), x];
  };
  return doc
    .all()
    .filter(({ kind, hidden, layer }) => kind !== 'group' && !hidden && layer !== 'bg')
    .map((element) => ({ element, key: place(element) }))
    .sort((a, b) => a.key.reduce((found, value, index) => found || value - (b.key[index] ?? 0), 0))
    .map(({ element }) => element);
}

/** Brings an element into sight without changing the size, when it is out of it. */
export function reveal(kit: Kit, id: string): void {
  const box = kit.store.doc.boxOf(id);
  if (!box) return;
  const [x, y, w, h] = kit.engine.onScreen(box);
  const { width, height } = kit.engine.size;
  if (x >= 0 && y >= 0 && x + w <= width && y + h <= height) return;
  kit.engine.panBy(width / 2 - (x + w / 2), height / 2 - (y + h / 2));
}

export function step(kit: Kit, by: 1 | -1): boolean {
  const order = reading(kit);
  const byId = new Map(kit.store.doc.all().map((one) => [one.id, one]));
  const [current] = kit.ui.getState().selection;
  const from = current === undefined ? -1 : order.findIndex(({ id }) => unitOf(byId, id, kit.ui.getState().inside) === unitOf(byId, current, kit.ui.getState().inside));
  const next = order[from === -1 && by === -1 ? order.length - 1 : from + by];
  if (!next) return false;
  select(kit, [next.id]);
  reveal(kit, next.id);
  return true;
}
