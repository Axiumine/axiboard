// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Settings page's island in index.html: the page drawn in #settings-viewer-body at each open, and the licenses
// dialog. openSettingsViewer, closeSettingsViewer and openLicensesDialog are settingsMain()'s (the callers import it);
// their names on a test page are testing/page-names/views/settings/island.ts.
import * as React from 'react';
import { mountIsland } from '../../app/mount';
import { appendToPageBody } from '../../ui/overlay-target';
import { LicensesDialog } from './LicensesDialog';
import { setupSettings } from './SettingsPanel';

export function installSettingsIsland(): void {
  if (!document.getElementById('settings-viewer-body')) return;
  const controller = setupSettings();
  const el = document.createElement('div');
  el.hidden = true;
  // The host of the dialog's portal: not an overlay, it stays in this page's body.
  appendToPageBody(el);
  mountIsland(el, <LicensesDialog store={controller.licenses} />, { sync: true });
}
