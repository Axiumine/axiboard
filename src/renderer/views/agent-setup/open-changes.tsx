// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Opens the dialog of a project's agent setup in the window the user is in, a project's tab in a window of its own too. A
// click on the warning's notification opens it in the main window (install.tsx).
import { mountIsland, unmountIsland } from '../../app/mount';
import { appendToPageBody } from '../../ui/overlay-target';
import { ChangesDialog } from './ChangesDialog';

export function openAgentSetup(projectId: string): void {
  const host = document.createElement('div');
  host.hidden = true;
  appendToPageBody(host);
  const close = (): void => {
    unmountIsland(host);
    host.remove();
  };
  mountIsland(host, <ChangesDialog projectId={projectId} onClose={close} />);
}
