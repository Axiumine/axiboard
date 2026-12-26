// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/settings/island.tsx: openSettingsViewer (with the sidebar's reveal) and closeSettingsViewer,
// which app.js, nav-back.js, sidebar.js and session-overview-groups.js called by name, for the tests that drive a page
// by them (testing/page-names/README.md). openLicensesDialog was reached through settingsMain() only.
import { settingsMain } from '../../../../src/renderer/views/settings/SettingsPanel';
import { pageWindow } from '../../publish';

export function installSettingsIsland(target: Record<string, unknown> = pageWindow()): void {
  const settings = settingsMain();
  if (!settings) return;
  target.openSettingsViewer = settings.openSettingsViewer;
  target.closeSettingsViewer = settings.closeSettingsViewer;
}
