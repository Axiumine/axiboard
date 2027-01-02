// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// select.ts — choosing elements, and saying what happened, on screen and aloud.
import { unitOf } from '../../../../../../shared/src/workboard/members';
import type { BoardElement } from '../../../../../../shared/src/workboard/types';
import type { Kit } from '../kit';
import { spokenName } from '../model/names';

const TOAST_MS = 4000;

export const chosen = (kit: Kit): BoardElement[] => {
  const { selection } = kit.ui.getState();
  return [...selection].flatMap((id) => kit.store.doc.get(id) ?? []);
};

export const say = (kit: Kit, said: string): void => kit.ui.setState({ said });

/** A short notice at the bottom, read aloud too. */
export function tell(kit: Kit, text: string): void {
  const at = Date.now();
  kit.ui.setState({ toast: { text, at }, said: text });
  setTimeout(() => {
    if (kit.ui.getState().toast?.at === at) kit.ui.setState({ toast: null });
  }, TOAST_MS);
}

/** A member of a group brings the group with it, unless the user has entered it. */
export function withGroups(kit: Kit, ids: readonly string[]): string[] {
  const { doc } = kit.store;
  const { inside } = kit.ui.getState();
  const byId = new Map(doc.all().map((element) => [element.id, element]));
  const units = new Set(ids.filter((id) => byId.has(id)).map((id) => unitOf(byId, id, inside)));
  const members = doc.all().filter(({ id, kind }) => kind !== 'group' && units.has(unitOf(byId, id, inside)));
  return members.map(({ id }) => id);
}

function announce(kit: Kit, ids: ReadonlySet<string>): void {
  const [first] = ids;
  const element = first === undefined ? undefined : kit.store.doc.get(first);
  if (ids.size > 1) say(kit, `${ids.size} elements selected`);
  else if (element) say(kit, `${spokenName(element, kit.store.doc.get)} selected`);
}

export function select(kit: Kit, ids: readonly string[], { add = false }: { add?: boolean } = {}): void {
  const selection = new Set([...(add ? kit.ui.getState().selection : []), ...withGroups(kit, ids)]);
  kit.ui.setState({ selection });
  announce(kit, selection);
}

export function toggle(kit: Kit, id: string): void {
  const next = new Set(kit.ui.getState().selection);
  const unit = withGroups(kit, [id]);
  const isThere = next.has(id);
  for (const one of unit) {
    if (isThere) next.delete(one);
    else next.add(one);
  }
  kit.ui.setState({ selection: next });
}

export function clearSelection(kit: Kit): void {
  kit.ui.setState({ selection: new Set(), inside: null });
}
