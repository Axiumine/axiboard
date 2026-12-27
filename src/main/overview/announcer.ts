// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Tells the windows and the phones which sources of the Overview to read again. What changes within 300 ms goes in one
// event for each project, or in one without a project when it is about all of them.

const EVERY_MS = 300;
const CHANGED = 'overview-source-changed';

export interface Announcer {
  /** `projectId` null for every project. */
  add(projectId: string | null, sources: readonly string[]): void;
  /** Says nothing more of a project that is gone. */
  drop(projectId: string): void;
}

export function createAnnouncer(emit: (channel: string, ...args: unknown[]) => void): Announcer {
  const changed = new Map<string | null, Set<string>>();
  let isTimed = false;

  function tell(): void {
    isTimed = false;
    const told = [...changed];
    const everywhere = changed.get(null) ?? new Set<string>();
    changed.clear();
    for (const [projectId, sources] of told) {
      const names = projectId === null ? [...sources] : [...sources].filter((source) => !everywhere.has(source));
      if (names.length) emit(CHANGED, projectId, names);
    }
  }

  return {
    add(projectId, sources) {
      if (!sources.length) return;
      changed.set(projectId, new Set([...(changed.get(projectId) ?? []), ...sources]));
      if (isTimed) return;
      isTimed = true;
      setTimeout(tell, EVERY_MS).unref();
    },
    drop(projectId) {
      changed.delete(projectId);
    },
  };
}
