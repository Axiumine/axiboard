// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a view holds that is not saved yet: leaving it, or quitting, asks first and names what would be lost.
// A view says it with useUnsaved (hooks.ts).
import type { Dialogs } from './contract';

export interface Unsaved {
  /** What each view on screen says of itself; null when it holds nothing. */
  readonly holders: Set<() => string | null>;
}

export const createUnsaved = (): Unsaved => ({ holders: new Set() });

export const unsavedOf = ({ holders }: Unsaved): string[] => [...holders].flatMap((read) => read() ?? []);

/** Goes, at once when nothing would be lost, else only after a yes. The focus is on No. */
export function leaving(unsaved: Unsaved, dialogs: Dialogs, go: () => void): void {
  const lost = unsavedOf(unsaved);
  if (!lost.length) {
    go();
    return;
  }
  const ask = async (): Promise<void> => {
    if (await dialogs.confirm({ title: 'Leave without saving?', text: `Not saved: ${lost.join(', ')}. It is lost if you leave.`, yes: 'Leave', danger: true })) go();
  };
  void ask();
}
