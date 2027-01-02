// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// menus.ts — the entries of the menus: of the chosen elements (right click, More) and of the board itself.
import { around } from '../../../../../../shared/src/workboard/geometry';
import type { NewElement, Point } from '../../../../../../shared/src/workboard/types';
import type { Kit } from '../kit';
import { titleOf } from '../model/names';
import { chosen } from '../session/select';
import type { MenuEntry } from '../session/state';
import { copies } from '../../../../../../shared/src/workboard/copying';
import { newId } from '../model/ids';
import { attached, bareChosen, duplicate, frameAround, group, remove, selectAll, setLock, ungroup } from './edit';
import { add, middle, topOrder } from './make';

/** What Copy in a menu keeps, as a menu cannot read the clipboard of the system. */
const kept = new WeakMap<Kit, NewElement[]>();

function copyFromMenu(kit: Kit): void {
  kept.set(kit, bareChosen(kit));
  kit.host.copyText(
    chosen(kit)
      .map((element) => titleOf(element, kit.store.doc.get))
      .join('\n'),
  );
}

function pasteKept(kit: Kit, at: Point): void {
  const elements = kept.get(kit) ?? [];
  const box = around(elements.map((element) => element.box));
  if (!box) return;
  const own = new Map(elements.map((element) => [element.id, element.box]));
  add(
    kit,
    copies(elements, (id) => own.get(id), { newId, dx: at[0] - box[0], dy: at[1] - box[1], above: topOrder(kit) }),
  );
}

export function elementMenu(kit: Kit): MenuEntry[] {
  const elements = chosen(kit);
  const ids = elements.map(({ id }) => id);
  const isLocked = elements.every(({ lock }) => lock);
  const isGrouped = elements.some(({ parent }) => parent !== undefined);
  return [
    { label: 'Copy', icon: 'copy', keys: '⌘C', run: () => copyFromMenu(kit) },
    { label: 'Duplicate', icon: 'copy', keys: '⌘D', run: () => duplicate(kit) },
    { label: 'Group', icon: 'group', keys: '⌘G', disabled: ids.length < 2, run: () => group(kit) },
    ...(isGrouped ? [{ label: 'Ungroup', icon: 'group', keys: '⇧⌘G', run: () => ungroup(kit) }] : []),
    { label: 'Add a frame around', icon: 'frame', run: () => frameAround(kit) },
    '-',
    { label: isLocked ? 'Unlock' : 'Lock', icon: isLocked ? 'unlock' : 'lock', run: () => setLock(kit, !isLocked) },
    { label: 'Properties', icon: 'sliders', run: () => kit.ui.setState({ right: 'properties' }) },
    '-',
    { label: 'Delete', icon: 'trash', keys: '⌫', disabled: isLocked, run: () => remove(kit) },
    { label: 'Delete with connectors', icon: 'trash', disabled: isLocked || attached(kit, ids).length === 0, run: () => remove(kit, { wires: true }) },
  ];
}

export function boardMenu(kit: Kit, at: Point = middle(kit)): MenuEntry[] {
  return [
    { label: 'Paste', icon: 'copy', keys: '⌘V', disabled: !kept.has(kit), run: () => pasteKept(kit, at) },
    { label: 'Insert…', icon: 'plus', keys: '/', run: () => kit.ui.setState({ popup: { kind: 'insert', mark: '/' } }) },
    { label: 'Select all', icon: 'select', keys: '⌘A', run: () => selectAll(kit) },
    '-',
    { label: 'Fit all', icon: 'fit', keys: '⇧1', run: () => kit.engine.fit() },
    { label: 'Recently deleted', icon: 'trash', run: () => kit.ui.setState({ right: 'deleted' }) },
  ];
}
