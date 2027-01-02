// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which list the sidebar shows. It is the one of the tab in use, but with the compact sidebar another can be looked at over
// the page (views/sidebar/compact.ts) while the page stays on its own: what searches or draws the list asks here, what
// concerns the page asks app.activeTab.
import { app } from './state';

let peeked: string | null = null;

/** The tab whose list is in the sidebar. */
export const listTab = (): string => peeked ?? app.activeTab;

/** Another list than that of the tab in use is looked at; null: no more. */
export function peekTab(tab: string | null): void {
  peeked = tab;
}
