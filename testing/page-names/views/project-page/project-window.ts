// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page global PROJECT_WINDOW_RUN of views/project-page/project-window.ts (what the main window does for a project
// window: main.js's PROJECT_WINDOW_RUN), and PROJECT_WINDOW (an accessor over the page's window mode, ../../app/shell/window-mode.ts),
// for the tests that drive a page by them (testing/page-names/README.md).
import { PROJECT_WINDOW_RUN } from '../../../../src/renderer/views/project-page/project-window';
import { publishWindowMode } from '../../app/shell/window-mode';

export function installProjectWindow(target: object = window): void {
  publishWindowMode(target);
  Object.defineProperty(target, 'PROJECT_WINDOW_RUN', { value: PROJECT_WINDOW_RUN, writable: true, configurable: true, enumerable: true });
}
