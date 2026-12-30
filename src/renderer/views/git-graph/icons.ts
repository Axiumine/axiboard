// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph's icons as HTML: the page's (PICONS), else the few the tab brings itself (render.ts re-exports them).
import { pageDeps } from './page-deps';

type IconFn = (size?: number) => string;
const isIcon = (entry: unknown): entry is IconFn => typeof entry === 'function';

/**
 * An icon's markup: projects-view.js's PICONS when it has one by that name,
 * else the few this tab brings itself.
 */
export function gitGraphIcon(name: string, size?: number): string {
  const picons: Record<string, unknown> = pageDeps.PICONS();
  if (isIcon(picons[name])) return picons[name](size);
  const icon = GG_FALLBACK_ICONS[name];
  return typeof icon === 'function' ? icon(size || 14) : icon || '';
}

export function gitGraphLineIcon(paths: string): IconFn {
  return (size) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
}

const GG_FALLBACK_ICONS: Record<string, IconFn | string> = {
  // The History's checkboxes and its Compare.
  selectAll: gitGraphLineIcon('<path d="M18 6 7 17l-5-5"/><path d="m22 10-7.5 7.5L13 16"/>'),
  selectNone: gitGraphLineIcon('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>'),
  more: (s = 14) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>`,
  compare: gitGraphLineIcon('<circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M13 6h3a2 2 0 0 1 2 2v7"/><path d="M11 18H8a2 2 0 0 1-2-2V9"/>'),
  popOut: gitGraphLineIcon('<path d="M14 3h7v7"/><path d="M21 3l-9 9"/><path d="M19 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5"/>'),
  // A file open in a record, expanded over the window.
  maximize: gitGraphLineIcon('<path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="M21 3l-7 7"/><path d="M3 21l7-7"/>'),
  // The Uncommitted Changes back among the commits.
  restore: gitGraphLineIcon('<path d="M4 14h6v6"/><path d="M20 10h-6V4"/><path d="M14 10l7-7"/><path d="M3 21l7-7"/>'),
  branch: '<svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3v12"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/></svg>',
  tag: '<svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42Z"/><circle cx="7.5" cy="7.5" r="1.5"/></svg>',
};
