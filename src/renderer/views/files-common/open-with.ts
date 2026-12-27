// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Open With… (macOS): the applications picked last, kept in localStorage (was in project-files-view.js).

export const OPEN_WITH_RECENT_KEY = 'files.openWithRecent';

export interface OpenWithApp {
  path: string;
  name: string;
}

export function recentOpenWithApps(): OpenWithApp[] {
  try {
    return (JSON.parse(localStorage.getItem(OPEN_WITH_RECENT_KEY) || '[]') as OpenWithApp[]).filter((a) => a?.path && a?.name).slice(0, 5);
  } catch {
    return [];
  }
}

export function rememberOpenWithApp(app: OpenWithApp): void {
  const next = [app, ...recentOpenWithApps().filter((a) => a.path !== app.path)].slice(0, 5);
  localStorage.setItem(OPEN_WITH_RECENT_KEY, JSON.stringify(next));
}
