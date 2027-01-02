// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// keys-command.ts — the keys held with Cmd or Ctrl. Copy, cut and paste are not here: they are the events of the page
// (commands/clipboard.ts). Cmd and the arrows are the app's.
import { duplicate, group, selectAll, ungroup } from '../commands/edit';
import type { Kit } from '../kit';

type Key = (kit: Kit, event: KeyboardEvent) => void;

const KEYS: Readonly<Record<string, Key>> = {
  z: (kit, event) => kit.store.step(event.shiftKey ? 'redo' : 'undo'),
  y: (kit) => kit.store.step('redo'),
  a: selectAll,
  d: (kit) => duplicate(kit),
  g: (kit, event) => (event.shiftKey ? ungroup(kit) : group(kit)),
  f: (kit) => kit.ui.setState({ popup: { kind: 'search' } }),
  '0': (kit) => kit.engine.zoomTo(1),
  '=': (kit) => kit.engine.zoomTo(kit.engine.view.z * 1.25),
  '+': (kit) => kit.engine.zoomTo(kit.engine.view.z * 1.25),
  '-': (kit) => kit.engine.zoomTo(kit.engine.view.z / 1.25),
};

export function commandKey(kit: Kit, event: KeyboardEvent): boolean {
  const key = event.key.toLowerCase();
  if (event.altKey || !Object.hasOwn(KEYS, key)) return false;
  KEYS[key]?.(kit, event);
  return true;
}
