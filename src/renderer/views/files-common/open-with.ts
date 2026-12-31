// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Open With… (macOS): the applications picked last, kept in localStorage (was in project-files-view.js).

import { fieldsIn, isList } from '../../../common/unknown-values';

export const OPEN_WITH_RECENT_KEY = 'files.openWithRecent';

export interface OpenWithApp {
  path: string;
  name: string;
}

/** An entry of the kept list that names an application: what was stored may hold anything. */
function isApp(kept: unknown): kept is OpenWithApp {
  const { path, name } = fieldsIn(kept);
  return !!path && !!name;
}

export function recentOpenWithApps(): OpenWithApp[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(OPEN_WITH_RECENT_KEY) || '[]');
    return isList(kept) ? kept.filter(isApp).slice(0, 5) : [];
  } catch {
    return [];
  }
}

export function rememberOpenWithApp(app: OpenWithApp): void {
  const next = [app, ...recentOpenWithApps().filter((a) => a.path !== app.path)].slice(0, 5);
  localStorage.setItem(OPEN_WITH_RECENT_KEY, JSON.stringify(next));
}
