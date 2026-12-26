// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The query of an Overview's layout, apart from what reads it, which imports the connection that reads it again.

/** The layout of a project, or of every project without an id, as an overview-layout-changed event names it. */
export function overviewLayoutKey(projectId: string | null): string[] {
  return projectId === null ? ['overview-layout'] : ['overview-layout', projectId];
}
