// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dialog of a project's agent setup in the main window: a click on the
// warning's notification brings this window forward and names the project.
import { useState } from 'react';
import type { ReactElement } from 'react';
import { mountIsland } from '../../app/mount';
import { projectWindow, sessionWindow } from '../../app/shell/window-mode';
import { useIpcEvent } from '../../state/useIpcEvent';
import { appendToPageBody } from '../../ui/overlay-target';
import { ChangesDialog } from './ChangesDialog';

function AgentSetupDialog(): ReactElement | null {
  const [asked, setAsked] = useState<{ projectId: string; time: number } | null>(null);
  useIpcEvent(window.api.onOpenAgentSetup, (projectId: string) => {
    setAsked((before) => ({ projectId, time: (before?.time ?? 0) + 1 }));
  });
  if (!asked) return null;
  // A key of its own for each click: the dialog reads the files anew.
  return (
    <ChangesDialog
      key={asked.time}
      projectId={asked.projectId}
      onClose={() => {
        setAsked(null);
      }}
    />
  );
}

/** Called by islands/index.tsx. A project's or a session's window is not where the notification leads. */
export function installAgentSetup(): void {
  if (projectWindow() || sessionWindow()) return;
  const host = document.createElement('div');
  host.hidden = true;
  appendToPageBody(host);
  mountIsland(host, <AgentSetupDialog />, { sync: true });
}
