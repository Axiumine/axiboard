// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which sessions changed something in Axiboard with their tools: their menus
// offer to show it. A menu is built when it opens, so the list is only kept.

let changed: ReadonlySet<string> = new Set();

export const hasSessionChanges = (sessionId: string): boolean => changed.has(sessionId);

export function watchSessionChanges(): void {
  const take = (sessionIds: string[]): void => {
    changed = new Set(sessionIds);
  };
  void window.api.getChangedSessions().then(take);
  window.api.onSessionChangesChanged(take);
}
