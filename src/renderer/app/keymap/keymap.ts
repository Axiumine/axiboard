// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The KeymapService (R22b): the page's keyboard shortcuts as bindings with an
// explicit place, instead of keydown listeners spread across modules.
//
// A binding says where it listens (`target`: the window or the document), in
// which phase (`phase`: capture or bubble), in which windows (`windows`:
// 'both', this window and the detached sidebar's while it exists, or 'this',
// this window only) and its `priority` in that group (lower first; equal:
// registration order). Each group is ONE native listener, added (through
// views/sidebar/owner-document.tsx) when the group's first binding registers
// and kept from then on: its place among the page's other listeners of that
// target and phase is the moment the first of its bindings registered, as the
// listener it replaces had. A binding returns true when it took the key: the
// group's later bindings are skipped (the event itself is not stopped).
//
// Escape through a dialog stack: `pushEscapeLayer()` puts a dialog (or a menu)
// on the stack; Escape goes to the top one only, through the group the layer
// names, and the layer is popped by the returned function (when the dialog
// closes). The stack is checked in its group's order like any other binding.
//
// The bindings and where they come from: src/renderer/README.md, "Keyboard".
import { listenOnBothWindows, listenOnThisWindow } from '../../views/sidebar/owner-document';

export type KeyTarget = 'window' | 'document';
export type KeyPhase = 'capture' | 'bubble';
export type KeyWindows = 'both' | 'this';
export type KeyType = 'keydown' | 'keyup';

export interface KeyBinding {
  /** A name, for tests and the README's table. */
  id: string;
  type?: KeyType | undefined;
  target: KeyTarget;
  phase: KeyPhase;
  windows: KeyWindows;
  /** Lower runs first within the group; equal: registration order. */
  priority?: number | undefined;
  /** Return true when the key was taken: the group's later bindings are skipped. Anything else it returns is ignored. */
  handler: (event: KeyboardEvent) => unknown;
}

interface Registered extends Required<Omit<KeyBinding, 'handler' | 'type' | 'priority'>> {
  type: KeyType;
  priority: number;
  handler: KeyBinding['handler'];
  order: number;
}

interface Group {
  key: string;
  bindings: Registered[];
}

// One set of groups per page (the document or window a group listens on: a test may give the page a new one).
const pages = new WeakMap<object, Map<string, Group>>();
const allGroups = new Set<Group>();
let counter = 0;

function pageGroups(target: KeyTarget): Map<string, Group> {
  const key: object = target === 'window' ? window : document;
  let found = pages.get(key);
  if (!found) {
    found = new Map();
    pages.set(key, found);
  }
  return found;
}

function groupKey(type: KeyType, target: KeyTarget, phase: KeyPhase, windows: KeyWindows): string {
  return `${type} ${target} ${phase} ${windows}`;
}

// The groups listen to keydown and keyup only (KeyType): what they hear is a keyboard event.
function keyEvent(event: Event): KeyboardEvent;
function keyEvent(event: Event): Event {
  return event;
}

function dispatch(group: Group, event: Event): void {
  // A snapshot: a binding that unregisters (or registers) another while the key runs does not change this key's round.
  for (const binding of [...group.bindings]) {
    if (!group.bindings.includes(binding)) continue;
    if (binding.handler(keyEvent(event)) === true) return;
  }
}

function ensureGroup(type: KeyType, target: KeyTarget, phase: KeyPhase, windows: KeyWindows): Group {
  const key = groupKey(type, target, phase, windows);
  const groups = pageGroups(target);
  let group = groups.get(key);
  if (group) return group;
  const made: Group = { key, bindings: [] };
  groups.set(key, made);
  allGroups.add(made);
  const listen = windows === 'both' ? listenOnBothWindows : listenOnThisWindow;
  listen(target, type, (event) => dispatch(made, event), { capture: phase === 'capture' });
  group = made;
  return group;
}

/** Register a binding; returns its removal. */
export function registerKeys(binding: KeyBinding): () => void {
  const type = binding.type ?? 'keydown';
  const group = ensureGroup(type, binding.target, binding.phase, binding.windows);
  const registered: Registered = { ...binding, type, priority: binding.priority ?? 0, order: counter++ };
  group.bindings.push(registered);
  group.bindings.sort((a, b) => a.priority - b.priority || a.order - b.order);
  return () => {
    const at = group.bindings.indexOf(registered);
    if (at >= 0) group.bindings.splice(at, 1);
  };
}

/** The bindings, group by group in dispatch order (tests, the README's table). */
export function keymapBindings(): Array<{ group: string; ids: string[] }> {
  return [...pageGroups('document').values(), ...pageGroups('window').values()].map((group) => ({ group: group.key, ids: group.bindings.map((binding) => binding.id) }));
}

// ---- Escape through a dialog stack ----

interface EscapeLayer {
  id: string;
  onEscape: (event: KeyboardEvent) => void;
}

type EscapeStacks = Map<string, { layers: EscapeLayer[]; stop: () => void }>;
const escapePages = new WeakMap<object, EscapeStacks>();
const allEscapeStacks = new Set<EscapeStacks>();

function pageStacks(target: KeyTarget): EscapeStacks {
  const key: object = target === 'window' ? window : document;
  let found = escapePages.get(key);
  if (!found) {
    found = new Map();
    escapePages.set(key, found);
    allEscapeStacks.add(found);
  }
  return found;
}

/**
 * Put a dialog on the Escape stack of its group (target, phase, windows); while
 * it is the top one, Escape calls `onEscape` and no layer under it. Returns the pop.
 */
export function pushEscapeLayer(layer: EscapeLayer, where: { target: KeyTarget; phase: KeyPhase; windows: KeyWindows; priority?: number }): () => void {
  const key = groupKey('keydown', where.target, where.phase, where.windows);
  const escapeStacks = pageStacks(where.target);
  let stack = escapeStacks.get(key);
  if (!stack) {
    const layers: EscapeLayer[] = [];
    const stop = registerKeys({
      id: `escape-stack (${key})`,
      target: where.target,
      phase: where.phase,
      windows: where.windows,
      priority: where.priority ?? 0,
      handler: (event) => {
        if (event.key !== 'Escape') return false;
        const top = layers[layers.length - 1];
        if (!top) return false;
        top.onEscape(event);
        return true;
      },
    });
    stack = { layers, stop };
    escapeStacks.set(key, stack);
  }
  const entry: EscapeLayer = { ...layer };
  stack.layers.push(entry);
  const { layers } = stack;
  return () => {
    const at = layers.indexOf(entry);
    if (at >= 0) layers.splice(at, 1);
  };
}

/** The Escape stacks, bottom to top (tests). */
export function escapeLayers(): Array<{ group: string; ids: string[] }> {
  return [...pageStacks('document').entries(), ...pageStacks('window').entries()].map(([group, stack]) => ({ group, ids: stack.layers.map((layer) => layer.id) }));
}

/** Tests: forget every binding and stack (the native listeners stay, empty). */
export function resetKeymapForTests(): void {
  for (const group of allGroups) group.bindings.length = 0;
  for (const stacks of allEscapeStacks) stacks.clear();
}
