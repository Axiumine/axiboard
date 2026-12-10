// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Task Manager in the main window (index.html's #process-viewer): the
// host made of the shell's globals, the subscription that opens a session or a
// task's output asked for by the Task Manager's own window, and
// openProcessViewer / closeProcessViewer, which the app shell, nav-back.js and the
// status bar call. Same behaviour as process-viewer.js in index.html: its
// golden (testing/golden/r1/__goldens__/task-manager-main.json) pins it.
import * as React from 'react';
import { TaskManagerController } from './controller';
import { TaskManagerBody } from './TaskManager';
import { appGlobals } from './legacy';
import type { Owner, OwnerRef, TaskManagerHost } from './types';

interface MainApi {
  onTaskManagerOpenOwner?: (listener: (owner: OwnerRef) => void) => (() => void) | void;
}
const api = (): MainApi => (window as unknown as { api: MainApi }).api;

/** The main window's host: its sessions, and opening a session or a task's output here. */
export function mainWindowHost(): TaskManagerHost {
  const sessionFor = (id: string) => appGlobals().sessionMap.get(id) || appGlobals().pendingSessions.get(id)?.session || null;
  const openOwnerHere = (owner: OwnerRef) => {
    const g = appGlobals();
    if (owner.kind === 'task') {
      g.showTaskLog(owner.projectPath, owner.label);
      return;
    }
    const session = sessionFor(owner.id);
    if (session) g.selectSession(session);
    else if (g.openSessions.has(owner.id)) g.showSession(owner.id);
  };
  return {
    standalone: false,
    sessionFor,
    openOwner: openOwnerHere,
    // A session asked to stop: the sidebar forgets it at once, as its own Stop does.
    stopRequested: (owner: Owner) => {
      if (owner.kind !== 'session') return;
      const g = appGlobals();
      g.activePtyIds.delete(owner.id);
      if (!g.gridViewActive && g.activeSessionId === owner.id) g.setActiveSession(null);
    },
    stopped: (owner: Owner) => { if (owner.kind === 'session') appGlobals().refreshSidebar(); },
    forceStopped: (owner: Owner) => {
      if (owner.kind !== 'session') return;
      appGlobals().activePtyIds.delete(owner.id);
      appGlobals().refreshSidebar();
    },
  };
}

/**
 * The Task Manager in the main window, set up on the page: the controller on
 * the viewer's header and body, the close button, the subscription that opens
 * a session or a task's output; openViewer and closeViewer of the controller are
 * the page's openProcessViewer and closeProcessViewer.
 */
export function setupProcessViewer(): { controller: TaskManagerController; dispose(): void } {
  const host = mainWindowHost();
  const controller = new TaskManagerController(host, {
    viewer: document.getElementById('process-viewer'),
    status: document.getElementById('process-viewer-status'),
    refresh: document.getElementById('process-viewer-refresh'),
  });
  controller.start();
  const close = document.getElementById('process-viewer-close');
  const onClose = () => controller.closeViewer();
  close?.addEventListener('click', onClose);
  // Open from the Task Manager's own window: the session or task shows here.
  const off = api().onTaskManagerOpenOwner?.((owner) => host.openOwner(owner));
  return {
    controller,
    dispose: () => {
      controller.dispose();
      close?.removeEventListener('click', onClose);
      if (typeof off === 'function') off();
    },
  };
}

/** The body of the viewer, drawn from a controller set up with setupProcessViewer. */
export function ProcessViewerBody({ controller }: { controller: TaskManagerController }): React.ReactElement {
  return <TaskManagerBody controller={controller} />;
}
