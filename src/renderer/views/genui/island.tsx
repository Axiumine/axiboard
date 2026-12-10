// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Generative UI dialog's host in index.html: mounted once per page, so the main window and the session windows
// (index.html?sessionWindow=<id>, which run the same islands entry and make their terminals through
// createTerminalEntry) both open it. openGenUiDialog is genui-dialog.tsx's.
import { mountIsland } from '../../app/mount';
import { appendToPageBody } from '../../ui/overlay-target';
import { GenUiDialog, genUiStore } from './genui-dialog';

export function installGenUiDialog(): void {
  const el = document.createElement('div');
  el.hidden = true;
  // The host of the dialog's portal: not an overlay, it stays in this page's body.
  appendToPageBody(el);
  mountIsland(el, <GenUiDialog store={genUiStore} />, { sync: true });
}
