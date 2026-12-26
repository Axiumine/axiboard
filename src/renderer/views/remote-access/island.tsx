// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The mobile app access island in index.html: the controller on the sidebar
// header's phone button (and the dot on the expand button), set up at once as
// remote-access.js was, and the dialog mounted at the end of the body.
import { mountIsland } from '../../app/mount';
import { appendToPageBody } from '../../ui/overlay-target';
import { RemoteAccessDialog, setupRemoteAccess, type RemoteAccessController } from './RemoteAccess';

let installed: RemoteAccessController | null = null;

/** Opens the dialog of the mobile access, where the tunnels are set up. */
export function openRemoteAccess(): void {
  installed?.open();
}

export function installRemoteAccessIsland(): void {
  // A page without the preload (a test's) has none.
  const { api }: { api?: unknown } = window;
  if (!api) return;
  const controller = setupRemoteAccess();
  if (!controller) return;
  installed = controller;
  const el = document.createElement('div');
  el.hidden = true;
  // The host of the dialog's portal: not an overlay, it stays in this page's body.
  appendToPageBody(el);
  mountIsland(el, <RemoteAccessDialog controller={controller} />, { sync: true });
}
