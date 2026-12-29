// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The parts of Electron that need a desktop. What only tells something does nothing; what would answer with a screen, a
// microphone, a key or a tray refuses.
import { EventEmitter } from 'node:events';
import { lenient, notOnAServer } from './lenient';
import { trashItem } from './trash';

const refuse = (what: string) => (): never => {
  throw notOnAServer(what);
};

export const screen = Object.assign(new EventEmitter(), {
  // None, not a refusal: the main window asks it for the displays as it is made.
  getAllDisplays: (): never[] => [],
  getPrimaryDisplay: refuse('The screen'),
  getDisplayNearestPoint: refuse('The screen'),
  getCursorScreenPoint: refuse('The screen'),
});

export const desktopCapturer = { getSources: (): Promise<never> => Promise.reject(notOnAServer('The screen')) };

export const nativeImage = { createFromBitmap: refuse('A picture'), createFromBuffer: refuse('A picture'), createFromPath: refuse('A picture') };

export const globalShortcut = { register: (): boolean => false, unregister: (): void => undefined, isRegistered: (): boolean => false };

export const systemPreferences = {
  getMediaAccessStatus: (): string => 'denied',
  askForMediaAccess: (): Promise<boolean> => Promise.resolve(false),
};

export const utilityProcess = { fork: refuse('A helper process') };

export const powerMonitor = Object.assign(new EventEmitter(), { getSystemIdleTime: (): number => 0, getSystemIdleState: (): string => 'active' });

export const powerSaveBlocker = { start: (): number => 0, stop: (): void => undefined, isStarted: (): boolean => false };

export const nativeTheme = Object.assign(new EventEmitter(), { themeSource: 'system', shouldUseDarkColors: true });

export const Menu = { buildFromTemplate: (template: unknown) => ({ template }), setApplicationMenu: (): void => undefined };

export class Notification extends EventEmitter {
  static isSupported(): boolean {
    return false;
  }

  show(): void {}

  close(): void {}
}

/** The Mac's share sheet: there is none. */
export class ShareMenu {
  popup(): void {}
}

export const protocol = { registerSchemesAsPrivileged: (): void => undefined, handle: (): void => undefined };

export const session = { fromPartition: (): object => lenient({}), defaultSession: lenient({}) };

export const clipboard = { readText: (): string => '', writeText: (): void => undefined, clear: (): void => undefined };

export const net = { fetch: (...args: Parameters<typeof fetch>): Promise<Response> => fetch(...args) };

export const autoUpdater = new EventEmitter<Record<string, unknown[]>>();

export const ipcMain = Object.assign(new EventEmitter(), { handle: (): void => undefined, removeHandler: (): void => undefined });

export const shell = {
  trashItem,
  openExternal: (): Promise<never> => Promise.reject(notOnAServer('A web page')),
  openPath: (): Promise<string> => Promise.resolve(notOnAServer('Opening a file').message),
  showItemInFolder: (): void => undefined,
};
