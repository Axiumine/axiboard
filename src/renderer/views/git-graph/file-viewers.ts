// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor's viewers that fill the Git Graph's slots (the open file, an expanded file, the columns of a
// comparison). A viewer that is only dropped is never freed: its theme and preference listeners on window keep
// it. So each is destroyed when another takes its slot, when the slot is about to be drawn again or has left the
// page, and when the viewer kept out of a panel for a moment is not put back.

/** What the editor's viewers give back: a view that can be destroyed. */
interface Viewer {
  destroy?(): void;
}

/** The viewer in each slot. */
const held = new Map<Element, Viewer>();
/** The slots taken out of the page for a moment, to go back in (gitGraphKeepFileView). */
const parked = new Set<Element>();

/** Remember `viewer`, which fills `slot`; the one that was there is destroyed. Gives `viewer` back. */
export function holdFileViewer<T>(slot: Element | null | undefined, viewer: T): T {
  if (!slot) return viewer;
  releaseFileViewer(slot);
  if (viewer && typeof viewer === 'object') held.set(slot, viewer);
  return viewer;
}

/** Destroy the viewer in `slot`, if there is one. */
export function releaseFileViewer(slot: Element): void {
  const viewer = held.get(slot);
  held.delete(slot);
  parked.delete(slot);
  viewer?.destroy?.();
}

/** Destroy the viewers in `container`, which is about to be drawn again. */
export function releaseFileViewersIn(container: Element): void {
  for (const slot of [...held.keys()]) if (container.contains(slot)) releaseFileViewer(slot);
}

/** Destroy the viewers whose slot has left the page, but for those parked. */
export function releaseGoneFileViewers(): void {
  for (const slot of [...held.keys()]) if (!slot.isConnected && !parked.has(slot)) releaseFileViewer(slot);
}

/** `slot` is out of the page for a moment, and its viewer is to stay. */
export function parkFileViewer(slot: Element): void {
  parked.add(slot);
}

/** `slot` is back in the page. */
export function unparkFileViewer(slot: Element): void {
  parked.delete(slot);
}

/** The viewer kept out of a panel is not put back: it goes. */
export function dropKeptFileView(state: { keptFileView: unknown }): void {
  const kept = state.keptFileView as { host: Element } | null;
  if (kept) releaseFileViewer(kept.host);
  state.keptFileView = null;
}
