// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar's project list, drawers, order dragging and menus (legacy projects-view.js, "Sidebar: the project list" ...
// "Session lists" and "Menus"): the functions live in list-rows.ts, list-render.ts, order-drag.ts, drawers-model.ts,
// drawers-render.ts, menus-items.ts and menus-ask.tsx, imported by their callers; what they read from the other scripts
// comes through list-env.ts. Installing it gives the page's environments and wires the grouping combo. (Their names on a
// test page are testing/page-names/views/projects/list-island.ts.)
import { wireGroupSelect } from './drawers-render';
import { installPageEnvs } from './page-envs';

/** Wires the grouping combo once the page has it (the legacy file did it as it loaded, at the end of the body). */
function wireGroupSelectWhenReady(): void {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => wireGroupSelect(), { once: true });
  else wireGroupSelect();
}

export function installProjectList(): void {
  installPageEnvs();
  wireGroupSelectWhenReady();
}
