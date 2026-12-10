// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The web page's islands: openWebPagePanel (the Pull Requests and Actions views
// import it, through their page-deps.ts; nothing calls it by name any more), and
// web-window.html's window, drawn once the page's scripts have run (its pin reads
// icons.js's ICONS).
import { mountWebWindow } from './WebPage';

export function installWebPagePanel(): void {
  // Kept for islands/index.tsx, which calls it: nothing is published.
}

export function installWebWindow(): void {
  const mount = () => {
    const root = document.getElementById('web-window');
    if (root) mountWebWindow(root);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
  else mount();
}
