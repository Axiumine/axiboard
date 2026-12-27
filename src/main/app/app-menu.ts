// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The application menu, with its two items of the app's own: the licences, and the quit that
// stops the sessions too. Moved from main.ts unchanged.

import { app, Menu } from 'electron';
import type { BrowserWindow, MenuItemConstructorOptions } from 'electron';
import { present } from '../../common/unknown-values';
import { ABOUT } from '../license-documents';
import { showWindow } from '../window-lifecycle';
import type { ElectronMain } from '../main-types';

interface QuittingSession {
  exited?: boolean;
  stopRequested?: boolean;
  pty: { kill: () => unknown };
}

export interface AppMenuDeps<S extends QuittingSession> {
  dialog: ElectronMain['dialog'];
  mainWindow: () => BrowserWindow | null;
  createWindow: () => void;
  activeSessions: ReadonlyMap<string, S>;
  hcEngine: () => unknown;
}

/** The explicit way out for sessions that would otherwise outlive Axiboard in herdr-core. */
async function quitStoppingSessions<S extends QuittingSession>({ dialog, mainWindow, activeSessions, hcEngine }: AppMenuDeps<S>): Promise<void> {
  const running = [...new Set(activeSessions.values())].filter((s) => !s.exited);
  if (running.length) {
    const win = mainWindow();
    const { response } = await dialog.showMessageBox(win && !win.isDestroyed() ? win : undefined, {
      type: 'warning',
      buttons: ['Stop All and Quit', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      message: `Stop ${running.length} running session${running.length === 1 ? '' : 's'} and quit?`,
      detail: hcEngine() ? 'A plain Quit leaves them running in herdr-core, to pick up on the next start.' : 'Quitting stops them either way.',
    });
    if (response !== 0) return;
    const stops = running.map((session) => {
      session.stopRequested = true;
      try {
        return session.pty.kill();
      } catch {
        return null;
      }
    });
    // hc ends them on its side; wait for the requests to go out before the connection closes.
    await Promise.race([Promise.allSettled(stops), new Promise((r) => setTimeout(r, 3000))]);
  }
  app.quit();
}

/** Licenses… in the app menu: the main window shows them (licenses-dialog.js). */
function showLicenses<S extends QuittingSession>({ mainWindow, createWindow }: AppMenuDeps<S>): void {
  const win = mainWindow();
  if (win && !win.isDestroyed()) {
    showWindow(win);
    win.webContents.send('show-licenses');
    return;
  }
  createWindow();
  present(mainWindow(), 'main window').webContents.once('did-finish-load', () => present(mainWindow(), 'main window').webContents.send('show-licenses'));
}

const EDIT_MENU: MenuItemConstructorOptions = {
  label: 'Edit',
  submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }],
};

const VIEW_MENU: MenuItemConstructorOptions = {
  label: 'View',
  submenu: [{ role: 'toggleDevTools' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }],
};

function buildMenu<S extends QuittingSession>(deps: AppMenuDeps<S>): void {
  app.setAboutPanelOptions({ applicationName: 'Axiboard', applicationVersion: app.getVersion(), ...ABOUT });
  const template: MenuItemConstructorOptions[] = [
    {
      label: app.name,
      submenu: [
        { role: 'about' },
        { label: 'Licenses…', click: () => showLicenses(deps) },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        {
          label: 'Quit and Stop All Sessions…',
          click: () => {
            void quitStoppingSessions(deps);
          },
        },
        { role: 'quit' },
      ],
    },
    EDIT_MENU,
    VIEW_MENU,
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/** The app menu's start step: what builds it. */
export function createAppMenu<S extends QuittingSession>(deps: AppMenuDeps<S>): () => void {
  return () => buildMenu(deps);
}
