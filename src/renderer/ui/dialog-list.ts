// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list of names a dialog shows.
import { escapeHtml } from './utils';

const item = (content: string): string => `<span class="np-tree-item">${content}</span>`;

/** A short scrolling list for a dialog, capped at `max` lines (projects-view.js, dialogListHtml). */
export function dialogListHtml(lines: readonly string[], max = 8): string {
  const shown = lines.slice(0, max);
  const more = lines.length - shown.length;
  const rest = more > 0 ? item(`<em>+ ${more} more</em>`) : '';
  return `<div class="np-tree mono done-running-list">${shown.map((n) => item(escapeHtml(n))).join('')}${rest}</div>`;
}
