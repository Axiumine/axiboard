// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// tick.ts — a press on the box of a task ticks it where it stands, with no writing.
import type { Rich } from '../../../../../../shared/src/workboard/types';
import type { Kit } from '../kit';

/** The width of the box and the air after it, in the board. */
const BOX = 18;

function textOf(kit: Kit, id: string): Rich | undefined {
  const element = kit.store.doc.get(id);
  if (element?.lock) return undefined;
  return element?.kind === 'sticky' || element?.kind === 'text' || element?.kind === 'shape' ? element.props.text : undefined;
}

/** True when the press was on a box, and ticked it. */
export function tick(kit: Kit, event: PointerEvent, target: Element): boolean {
  const line = target.closest<HTMLElement>('.wb-rich > p[data-kind="task"]');
  const id = line?.closest('[data-id]')?.getAttribute('data-id');
  const rich = id ? textOf(kit, id) : undefined;
  if (!line || !id || !rich || event.clientX - line.getBoundingClientRect().left > BOX * kit.engine.view.z) return false;
  const at = [...(line.parentElement?.children ?? [])].indexOf(line);
  const p = rich.p.map((one, index) => {
    if (index !== at) return one;
    const { done, ...rest } = one;
    return done ? rest : { ...rest, done: true as const };
  });
  kit.store.commit([{ op: 'patch', id, set: { props: { text: { p } } } }]);
  return true;
}
