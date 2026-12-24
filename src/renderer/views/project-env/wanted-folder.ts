// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The folder whose file the Preload tab opens on, asked for by another part of the page: the tab takes it once, when it is drawn.
const wanted = new Map<string, string>();

export function wantEnvFolder(projectId: string, path: string): void {
  wanted.set(projectId, path);
}

export function takeWantedEnvFolder(projectId: string): string | undefined {
  const path = wanted.get(projectId);
  wanted.delete(projectId);
  return path;
}
