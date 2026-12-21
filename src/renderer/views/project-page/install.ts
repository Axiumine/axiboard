// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// R20b: the project page shell, out of legacy projects-view.js (from "Main area: which project
// view to show" to the end) and project-window.js. installProjectPage() (run by islands/index.tsx)
// does what those two scripts did as they loaded; the modules they declared are imported by their callers (the names they
// declared, as page globals, which the tests still drive a page by, are testing/page-names/views/project-page).
// - shell-install.ts: the main area (which project view to show, the session hook, the Overview
//   page, folder git state, the project's tab in its own window, track cards) and project-window.js.
// - tabs-install.ts: Plan and Todos tabs, the side cards, the Settings tab, the Move popover.
// - ../activity/install.ts: the Activity tab's way to open a session (it imports the viewer, which imports this page).
import { installActivity } from '../activity/install';
import { installProjectShell } from './shell-install';
import { installProjectTabs } from './tabs-install';

export function installProjectPage(): void {
  installProjectShell();
  installProjectTabs();
  installActivity();
}
