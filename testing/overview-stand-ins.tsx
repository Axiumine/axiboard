// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Typed stand-ins and readers for the Session Overview's tests (src/renderer/views/overview/*.test.tsx): an open
// terminal as the page holds it, a menu's rows, the records of a MutationObserver, the panel's state and the page
// globals of a world, so the tests need no `as`. A .tsx file (no JSX) because it reads renderer modules, which only
// tsconfig.renderer.json checks.
import { isRecord } from '../src/common/unknown-values';
import type { MenuEntry, MenuItem } from '../src/renderer/ui/menu-model';
import type { OverviewState } from '../src/renderer/views/overview/overview';
import { partly } from './stand-in';

/** An open terminal as the Overview page holds it (its `session` is the page's own kind). */
export type OverviewEntry = NonNullable<OverviewState['maximized']>;

/** `members` as the entry of an open terminal: what a test gives, the rest is not there. */
export function overviewEntry(members: Partial<OverviewEntry> = {}): OverviewEntry {
  return partly<OverviewEntry>(members);
}

/** Row `index` of `menu` (what showContextMenu was given); the test fails where there is none or the entry is a gap. */
export function menuRow(menu: readonly MenuEntry[] | undefined, index: number): MenuItem {
  const entry = menu?.[index];
  if (!entry) throw new Error(`no row ${index} in the menu`);
  return entry;
}

/** The rows of `menu` that are items (a menu may hold falsy gaps, which showContextMenu skips). */
export function menuRows(menu: readonly MenuEntry[] | undefined): MenuItem[] {
  return (menu ?? []).filter((entry): entry is MenuItem => !!entry);
}

/** A NodeList of `nodes`, for what a MutationObserver's record holds: it can be iterated and counted, which is all the page does. */
function nodeList(...nodes: Node[]): NodeList {
  return partly<NodeList>({ length: nodes.length, item: index => nodes[index] ?? null, [Symbol.iterator]: () => nodes.values() });
}

/** A record of a MutationObserver that says `added` came in and `removed` went out. */
export function mutation(added: Node[], removed: Node[] = []): MutationRecord {
  return partly<MutationRecord>({ addedNodes: nodeList(...added), removedNodes: nodeList(...removed) });
}

/** The state of the Overview's panel (views/overview/panel.ts, `ovPanel`), which the module does not export by type. */
interface OvPanelState {
  el: HTMLElement | null;
  timer: ReturnType<typeof setTimeout> | 0;
  seq: number;
  clis: string[] | null;
  listsKey: string;
  frame: number;
  sliders: Record<string, number>;
  popover: HTMLElement | null;
}

function isPanelState(value: unknown): value is OvPanelState {
  return isRecord(value) && 'el' in value && 'timer' in value && 'seq' in value && 'listsKey' in value && 'sliders' in value && 'popover' in value;
}

/** `ovPanel` of the panel's page globals (`overviewPanelPage.globals()`). */
export function ovPanelOf(globals: Record<string, unknown>): OvPanelState {
  const found = globals.ovPanel;
  if (!isPanelState(found)) throw new Error('the page globals hold no ovPanel');
  return found;
}

/** The global `name` the world published on the window, as it is now. */
export function windowGlobal(name: string): unknown {
  return Reflect.get(window, name);
}

/** The function `name` the world published on the window, called with `args`; the test fails where it is none. */
export function callWindowGlobal(name: string, ...args: unknown[]): unknown {
  const fn = windowGlobal(name);
  if (typeof fn !== 'function') throw new Error(`${name} is no function on the window`);
  const answer: unknown = Reflect.apply(fn, window, args);
  return answer;
}
