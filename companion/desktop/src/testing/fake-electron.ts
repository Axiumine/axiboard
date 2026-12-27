// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { EventEmitter } from 'node:events';

import { APP_URL } from '../addresses';
import { CHANNEL } from '../channels';

// In place of Electron, for the tests of main.ts: what its windows, the app
// and the system do then. A page that holds its unload keeps its window,
// unless the app prevents that.

const nothing = () => {};

const preventable = () => {
  const event = {
    defaultPrevented: false,
    preventDefault: () => {
      event.defaultPrevented = true;
    },
  };
  return event;
};

type Page = EventEmitter & { id: number; mainFrame: { url: string }; sent: unknown[][]; isHeld: boolean; getURL(): string };

export class FakeWindow extends EventEmitter {
  static all: FakeWindow[] = [];
  readonly webContents: Page;
  isGone = false;
  isShown = false;
  hasFocus = false;

  constructor() {
    super();
    const page = Object.assign(new EventEmitter(), {
      id: FakeWindow.all.length + 1,
      mainFrame: { url: APP_URL },
      sent: [] as unknown[][],
      isHeld: false,
      send: (...message: unknown[]) => {
        page.sent.push(message);
      },
      setZoomFactor: nothing,
      isCrashed: () => false,
      reload: nothing,
      getURL: () => APP_URL,
    });
    this.webContents = page;
    FakeWindow.all.push(this);
  }

  /** Whether its page lets it go. */
  isLetGo(): boolean {
    if (!this.webContents.isHeld) return true;
    const event = preventable();
    this.webContents.emit('will-prevent-unload', event);
    return event.defaultPrevented;
  }
  close(): void {
    const event = preventable();
    this.emit('close', event);
    if (!event.defaultPrevented && this.isLetGo()) this.destroy();
  }
  destroy(): void {
    if (this.isGone) return;
    this.isGone = true;
    this.isShown = false;
    this.emit('closed');
  }
  show(): void {
    this.isShown = true;
  }
  hide(): void {
    this.isShown = false;
  }
  focus(): void {
    /* the system gives it */
  }
  isFocused(): boolean {
    return this.hasFocus;
  }
  isDestroyed(): boolean {
    return this.isGone;
  }
  isMinimized(): boolean {
    return false;
  }
  isMaximized(): boolean {
    return false;
  }
  isFullScreen(): boolean {
    return false;
  }
  getBounds() {
    return { x: 0, y: 0, width: 800, height: 600 };
  }
  getNormalBounds() {
    return this.getBounds();
  }
  setTitle(): void {
    /* seen by nobody */
  }
  async loadURL(): Promise<void> {
    /* its page is this test */
  }
}

type PermissionAsked = (page: Page | null, permission: string, answer: (isAllowed: boolean) => void, details: { isMainFrame: boolean; mediaTypes?: string[] }) => void;

/** The computer the app runs on. `start` makes it new, with its folder of data. */
export function fakeElectron() {
  const ipc = new EventEmitter();
  const power = new EventEmitter();
  const asked = new Map<string, (event: object, ...args: unknown[]) => unknown>();
  const computer = {
    ipc,
    power,
    asked,
    dir: '',
    hasQuit: false,
    app: fakeApp(),
    /** What its user says to the system, asked for the microphone. */
    allowsMicrophone: async (): Promise<boolean> => true,
    asksPermission: null as PermissionAsked | null,
    start(dir: string): void {
      Object.assign(computer, { dir, hasQuit: false, app: fakeApp(), allowsMicrophone: async () => true, asksPermission: null });
      FakeWindow.all = [];
      ipc.removeAllListeners();
      power.removeAllListeners();
      asked.clear();
    },
    windowAt(index: number): FakeWindow {
      const found = FakeWindow.all[index];
      if (!found) throw new Error(`There is no window ${index}`);
      return found;
    },
    /** The page of a window tells the app something. */
    says: ({ webContents: page }: FakeWindow, channel: string, ...args: unknown[]) => ipc.emit(channel, { sender: page, senderFrame: page.mainFrame }, ...args),
    /** What the page of a window was told on a channel. */
    told: ({ webContents: { sent } }: FakeWindow, channel: string = CHANNEL.command): unknown[] => sent.filter(([name]) => name === channel).map(([, value]) => value),
    electron: () => ({
      app: computer.app,
      BrowserWindow: FakeWindow,
      ipcMain: Object.assign(ipc, {
        handle: (channel: string, run: (event: object, ...args: unknown[]) => unknown) => {
          asked.set(channel, run);
        },
      }),
      dialog: {},
      shell: {},
      safeStorage: {},
      net: {},
      powerMonitor: power,
      nativeImage: { createFromPath: nothing },
      systemPreferences: { askForMediaAccess: () => computer.allowsMicrophone() },
      Menu: { buildFromTemplate: () => ({}), setApplicationMenu: nothing },
      Notification: { isSupported: () => false },
      Tray: class {
        setContextMenu() {}
        on() {}
        setToolTip() {}
        destroy() {}
      },
      protocol: { registerSchemesAsPrivileged: nothing, handle: nothing },
      screen: { getAllDisplays: () => [], getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 1600, height: 900 } }) },
      session: {
        defaultSession: {
          setPermissionRequestHandler: (handler: PermissionAsked) => {
            computer.asksPermission = handler;
          },
          setPermissionCheckHandler: nothing,
        },
        fromPartition: () => ({ setPermissionRequestHandler: nothing, setPermissionCheckHandler: nothing, webRequest: { onBeforeRequest: nothing } }),
      },
    }),
  };

  function fakeApp() {
    const found = Object.assign(new EventEmitter(), {
      isPackaged: true,
      getPath: () => computer.dir,
      setPath: nothing,
      getAppPath: () => computer.dir,
      getVersion: () => '1.0.0',
      setAppUserModelId: nothing,
      setAsDefaultProtocolClient: nothing,
      requestSingleInstanceLock: () => true,
      isReady: () => true,
      whenReady: async () => {},
      /** Each window is closed, and one that stays calls it off. */
      quit: () => {
        const event = preventable();
        found.emit('before-quit', event);
        if (event.defaultPrevented) return;
        for (const window of FakeWindow.all) if (!window.isGone) window.close();
        computer.hasQuit = FakeWindow.all.every(({ isGone }) => isGone);
      },
    });
    return found;
  }

  return computer;
}
