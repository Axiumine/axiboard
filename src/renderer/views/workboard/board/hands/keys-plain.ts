// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// keys-plain.ts — the keys of one press: the tools, the arrows, Delete, Enter, Escape, Tab through the elements.
import { join, nudge, grow, order, remove } from '../commands/edit';
import type { Kit } from '../kit';
import { chosen, clearSelection, select } from '../session/select';
import type { Tool } from '../session/state';
import { act } from './double';
import { cancelGesture } from './pointer';
import { step } from './roving';

/** False when the press was of no use: it goes on. */
type Key = (kit: Kit, event: KeyboardEvent) => boolean;

const TOOLS: Readonly<Record<string, Tool>> = { v: 'select', h: 'hand', n: 'sticky', t: 'text', r: 'shape', s: 'shape', c: 'connector', f: 'frame' };

const ARROWS: Readonly<Record<string, readonly [number, number]>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** One step per press: the drag, the group, what is chosen, the tool. */
const escape: Key = (kit) => {
  const { inside, selection, tool } = kit.ui.getState();
  if (cancelGesture(kit)) return true;
  if (inside !== null) {
    kit.ui.setState({ inside: null });
    select(kit, [inside]);
  } else if (selection.size > 0) clearSelection(kit);
  else if (tool === 'select') return false;
  else kit.ui.setState({ tool: 'select' });
  return true;
};

const arrow: Key = (kit, event) => {
  const [dx, dy] = ARROWS[event.key] ?? [0, 0];
  if (kit.ui.getState().selection.size === 0) return false;
  const by = event.shiftKey ? 10 : 1;
  if (event.altKey) grow(kit, dx * by, dy * by);
  else nudge(kit, dx * by, dy * by);
  return true;
};

const del: Key = (kit) => {
  if (kit.ui.getState().selection.size === 0) return false;
  remove(kit);
  return true;
};

const NAMED: Readonly<Record<string, Key>> = {
  Escape: escape,
  ArrowLeft: arrow,
  ArrowRight: arrow,
  ArrowUp: arrow,
  ArrowDown: arrow,
  Delete: del,
  Backspace: del,
  Tab: (kit, event) => step(kit, event.shiftKey ? -1 : 1),
  Enter: (kit) => {
    const [one, more] = chosen(kit);
    if (!one || more) return false;
    act(kit, one);
    return true;
  },
  ContextMenu: () => false,
};

const insert = (kit: Kit, mark: '/' | '@'): boolean => {
  kit.ui.setState({ popup: { kind: 'insert', mark } });
  return true;
};

const layered: Key = (kit, event) => {
  if (kit.ui.getState().selection.size === 0) return false;
  const isForward = event.code === 'BracketRight';
  if (event.shiftKey) order(kit, isForward ? 'front' : 'back');
  else order(kit, isForward ? 'forward' : 'backward');
  return true;
};

const fit: Key = (kit, event) => {
  const { selection } = kit.ui.getState();
  if (event.code === 'Digit1') kit.engine.fit();
  else if (selection.size > 0) kit.engine.fit(selection);
  return true;
};

const space: Key = (kit) => {
  kit.ui.setState({ isSpaceDown: true });
  return true;
};

/** C joins two chosen elements; with anything else it is the connector tool. */
const tool: Key = (kit, event) => {
  const wanted = TOOLS[event.key.toLowerCase()];
  if (!wanted || event.altKey) return false;
  if (wanted !== 'connector' || !join(kit)) kit.ui.setState({ tool: wanted, isToolLocked: false });
  return true;
};

function bySign(event: KeyboardEvent): Key {
  if (event.code === 'Space') return space;
  if (event.code === 'BracketLeft' || event.code === 'BracketRight') return layered;
  if (event.shiftKey && (event.code === 'Digit1' || event.code === 'Digit2')) return fit;
  return tool;
}

export function plainKey(kit: Kit, event: KeyboardEvent): boolean {
  if (event.key === '/' || event.key === '@') return insert(kit, event.key);
  const named = NAMED[event.key];
  return (named ?? bySign(event))(kit, event);
}
