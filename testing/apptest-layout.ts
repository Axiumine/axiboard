// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tests of the app shell give getClientRects: jsdom lays nothing out.
import { partly } from './stand-in';

/** One box for an element that is on screen, none for one inside a hidden element: all the code asks is whether there is one. */
export function layoutRects(el: Element): DOMRectList {
  return partly<DOMRectList>({ length: el.closest('[hidden]') ? 0 : 1 });
}

/** The page the tabs are on: an element for each id of the shell, the tab strip and the sidebar's own. */
export function buildTabsPage(ids: Readonly<Record<string, string>>): void {
  for (const [name, id] of Object.entries(ids)) {
    const node = document.createElement(name === 'searchInput' ? 'input' : 'div');
    node.id = id;
    document.body.append(node);
  }
  const strip = document.createElement('div');
  strip.id = 'sidebar-tabs';
  for (const tab of ['sessions', 'projects', 'plans', 'stats', 'memory', 'other', '']) {
    const button = document.createElement('button');
    button.className = 'sidebar-tab';
    if (tab) button.dataset.tab = tab;
    strip.append(button);
  }
  document.body.append(strip);
  for (const id of ['overview-panel', 'sidebar', 'sidebar-collapse-btn', 'sidebar-expand-btn', 'sidebar-resize-handle']) {
    const node = document.createElement('div');
    node.id = id;
    document.body.append(node);
  }
}
