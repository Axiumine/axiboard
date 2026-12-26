// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The first half of legacy projects-view.js's page shell and of project-window.js: the main area's routing, the session
// hook, the project's page (header, tabs, Overview body, track cards), folder git state and the project's tab in a window
// of its own are modules their callers import. Installing it does what those scripts did as they loaded: the window's own
// state (PROJECT_WINDOW, the one value that stays on window), and the terminal following the project viewer's header.
// (The names those scripts declared, as page globals, are the tests': testing/page-names/views/project-page/shell-install.ts.)
import { installProjectWindow } from './project-window';
import { installProjectVisit } from './project-visit';
import { observeProjectViewer } from './routing';
import { call } from './shell-page';
import { projectViewerEl } from './shell-state';

export function installProjectShell(): void {
  // project-window.js: the window's own state first, as it was loaded before the other scripts.
  installProjectWindow();
  // The terminal follows the header (projects-view.js did it as it loaded).
  observeProjectViewer();
  // What is new since the last visit counts from when the project was last on screen.
  installProjectVisit({ project: () => call.selectedProject(), viewer: projectViewerEl });
}
