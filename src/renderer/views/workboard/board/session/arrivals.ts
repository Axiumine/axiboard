// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// arrivals.ts — what an agent adds or changes on the board in sight. The view stays where it is: what is in sight gets an
// outline and the agent's name for a while; what is not is said in a notice that offers to show it.
import { touches } from '../../../../../../shared/src/workboard/geometry';
import { same } from '../../../../../../shared/src/workboard/same';
import type { BoardElement } from '../../../../../../shared/src/workboard/types';
import type { Kit } from '../kit';
import type { DocChange } from '../model/doc';
import { say } from './select';

const MARK_MS = 7000;

interface Arrived {
  element: BoardElement;
  isNew: boolean;
}

function byAgents(kit: Kit, { ids, before }: DocChange): Arrived[] {
  return [...ids].flatMap((id) => {
    const element = kit.store.doc.get(id);
    const old = before.get(id);
    if (!element || element.by.session === null || element.kind === 'group') return [];
    return old && same(old.props, element.props) && same(old.box, element.box) ? [] : [{ element, isNew: !old }];
  });
}

function mark(kit: Kit, who: string, ids: readonly string[]): void {
  const marks = new Map(kit.ui.getState().marks);
  for (const id of ids) marks.set(id, who);
  kit.ui.setState({ marks });
  setTimeout(() => {
    const left = new Map(kit.ui.getState().marks);
    for (const id of ids) left.delete(id);
    kit.ui.setState({ marks: left });
  }, MARK_MS);
}

export function arrived(kit: Kit, change: DocChange): void {
  if (change.origin !== 'remote') return;
  const all = byAgents(kit, change);
  const [first] = all;
  if (!first) return;
  const who = first.element.by.name || 'An agent';
  const view = kit.engine.seen();
  const isInSight = ({ element }: Arrived): boolean => touches(view, kit.store.doc.boxOf(element.id) ?? element.box);
  const seen = all.filter(isInSight).map(({ element }) => element.id);
  const away = all.filter((one) => !isInSight(one)).map(({ element }) => element.id);
  if (seen.length > 0) mark(kit, who, seen);
  if (away.length > 0) kit.ui.setState({ away: { who, ids: away } });
  const what = all.length === 1 ? '1 element' : `${all.length} elements`;
  say(kit, `${who} ${first.isNew ? 'added' : 'changed'} ${what}`);
}

export function showAway(kit: Kit): void {
  const { away } = kit.ui.getState();
  if (!away) return;
  kit.ui.setState({ away: null });
  kit.engine.fit(away.ids, { margin: 160, most: kit.engine.view.z });
  mark(kit, away.who, away.ids);
}
