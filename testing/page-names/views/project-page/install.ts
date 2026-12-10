// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/project-page/install.ts (legacy projects-view.js from "Main area" to the end, and
// project-window.js), for the tests that drive a page by them (testing/page-names/README.md).
import { installProjectShell } from './shell-install';
import { installProjectTabs } from './tabs-install';

export function installProjectPage(target: Record<string, unknown> = window as unknown as Record<string, unknown>): void {
  installProjectShell(target);
  installProjectTabs(target);
}
