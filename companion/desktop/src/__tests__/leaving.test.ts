/** @jest-environment node */
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { APP_URL } from '../addresses';
import { CHANNEL } from '../channels';

// How the windows of Axiboard Remote close, and the app quits, while something in a page is not saved. In place of Electron
// there is what it does then: a page that holds its unload keeps its window, unless the app prevents that.

const preventable = () => {
  const event = { defaultPrevented: false, preventDefault: () => { event.defaultPrevented = true; } };
  return event;
};

type Page = EventEmitter & { id: number; mainFrame: { url: string }; sent: unknown[][]; isHeld: boolean };

class FakeWindow extends EventEmitter {
  static all: FakeWindow[] = [];
  readonly webContents: Page;
  isGone = false;
  isShown = false;

  constructor() {
    super();
    const page = Object.assign(new EventEmitter(), {
      id: FakeWindow.all.length + 1, mainFrame: { url: APP_URL }, sent: [] as unknown[][], isHeld: false,
      send: (...message: unknown[]) => { page.sent.push(message); },
      setZoomFactor: () => {}, isCrashed: () => false, reload: () => {},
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
  show(): void { this.isShown = true; }
  hide(): void { this.isShown = false; }
  focus(): void {}
  isDestroyed(): boolean { return this.isGone; }
  isMinimized(): boolean { return false; }
  isMaximized(): boolean { return false; }
  isFullScreen(): boolean { return false; }
  getBounds() { return { x: 0, y: 0, width: 800, height: 600 }; }
  getNormalBounds() { return this.getBounds(); }
  setTitle(): void {}
  async loadURL(): Promise<void> {}
}

const ipc = new EventEmitter();
const asked = new Map<string, (event: object, ...args: unknown[]) => unknown>();
let dir: string;
let hasQuit: boolean;
let app: ReturnType<typeof fakeApp>;

function fakeApp() {
  const found = Object.assign(new EventEmitter(), {
    isPackaged: true,
    getPath: () => dir, setPath: () => {}, getAppPath: () => dir, getVersion: () => '1.0.0', setAppUserModelId: () => {}, setAsDefaultProtocolClient: () => {},
    requestSingleInstanceLock: () => true, isReady: () => true, whenReady: async () => {},
    /** Each window is closed, and one that stays calls it off. */
    quit: () => {
      const event = preventable();
      found.emit('before-quit', event);
      if (event.defaultPrevented) return;
      for (const window of FakeWindow.all) if (!window.isGone) window.close();
      hasQuit = FakeWindow.all.every(({ isGone }) => isGone);
    },
  });
  return found;
}

const nothing = () => {};
const mockElectron = () => ({
  app, BrowserWindow: FakeWindow,
  ipcMain: Object.assign(ipc, { handle: (channel: string, run: (event: object, ...args: unknown[]) => unknown) => { asked.set(channel, run); } }),
  dialog: {}, shell: {}, safeStorage: {}, net: {}, powerMonitor: { on: nothing }, nativeImage: { createFromPath: nothing },
  Menu: { buildFromTemplate: () => ({}), setApplicationMenu: nothing },
  Notification: { isSupported: () => false },
  Tray: class { setContextMenu() {} on() {} setToolTip() {} destroy() {} },
  protocol: { registerSchemesAsPrivileged: nothing, handle: nothing },
  screen: { getAllDisplays: () => [], getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 1600, height: 900 } }) },
  session: { defaultSession: { setPermissionRequestHandler: nothing, setPermissionCheckHandler: nothing }, fromPartition: () => ({ setPermissionRequestHandler: nothing, setPermissionCheckHandler: nothing, webRequest: { onBeforeRequest: nothing } }) },
});

// The packages of desktop/ are not always installed where these tests run.
jest.mock('electron', () => mockElectron(), { virtual: true });
jest.mock('ws', () => ({ WebSocket: class {} }), { virtual: true });
jest.mock('../../../../src/main/secret-box', () => ({ createSecretBoxFor: () => ({}), isReleaseBuild: () => false }));

const windowAt = (index: number): FakeWindow => {
  const found = FakeWindow.all[index];
  if (!found) throw new Error(`There is no window ${index}`);
  return found;
};
const says = ({ webContents: page }: FakeWindow, channel: string, ...args: unknown[]) => ipc.emit(channel, { sender: page, senderFrame: page.mainFrame }, ...args);
/** How often its page was asked to close. */
const asks = ({ webContents: { sent } }: FakeWindow) => sent.filter(([channel, value]) => channel === CHANNEL.command && (value as { type: string }).type === 'close').length;
/** The user said what becomes of what is not saved, and then nothing holds the page. */
const answers = (window: FakeWindow, goes: boolean) => {
  if (goes) window.webContents.isHeld = false;
  says(window, CHANNEL.windowAnswer, goes);
};
const settle = async () => { for (let turn = 0; turn < 5; turn++) await Promise.resolve(); };

const system = process.platform;
let main: FakeWindow;

beforeEach(async () => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-remote-')));
  Object.defineProperty(process, 'platform', { value: 'linux' });
  FakeWindow.all = [];
  ipc.removeAllListeners();
  asked.clear();
  hasQuit = false;
  app = fakeApp();
  jest.resetModules();
  // It starts as it is loaded.
  jest.requireActual('../main');
  await settle();
  main = windowAt(0);
  main.show();
  says(main, CHANNEL.ready);
});

afterEach(() => {
  Object.defineProperty(process, 'platform', { value: system });
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('the main window with something unsaved in its page', () => {
  const ways: [string, () => void][] = [['its close button', () => main.close()], ['Quit', () => app.quit()]];

  it.each(ways)('stays with %s until the user said what becomes of it, and then goes', (_name, leave) => {
    main.webContents.isHeld = true;
    leave();
    expect(main.isGone).toBe(false);
    expect(asks(main)).toBe(1);
    answers(main, true);
    expect(main.isGone).toBe(true);
  });

  it.each(ways)('stays when the answer to %s is Cancel, and is asked again the next time', (_name, leave) => {
    main.webContents.isHeld = true;
    leave();
    answers(main, false);
    expect(main.isGone).toBe(false);
    expect(hasQuit).toBe(false);
    leave();
    expect(asks(main)).toBe(2);
    answers(main, true);
    expect(main.isGone).toBe(true);
  });

  it('comes out of the tray to ask, and after Cancel its close button hides it as before', () => {
    says(main, CHANNEL.keepRunning, 'Office');
    main.webContents.isHeld = true;
    main.close();
    expect(main.isShown).toBe(false);
    expect(asks(main)).toBe(0);
    app.quit();
    expect(main.isShown).toBe(true);
    expect(asks(main)).toBe(1);
    answers(main, false);
    main.close();
    expect(main.isGone).toBe(false);
    expect(main.isShown).toBe(false);
    expect(asks(main)).toBe(1);
    app.quit();
    answers(main, true);
    expect(hasQuit).toBe(true);
  });

  it('is not asked twice once it was let go, even if its page holds still', () => {
    main.webContents.isHeld = true;
    main.close();
    says(main, CHANNEL.windowAnswer, true);
    expect(main.isGone).toBe(true);
    expect(asks(main)).toBe(1);
  });

  it('holds neither the end of the session of the system nor the loading of its page again', () => {
    main.webContents.isHeld = true;
    expect(main.isLetGo()).toBe(true);
    expect(asks(main)).toBe(0);
    main.emit('query-session-end');
    main.close();
    expect(main.isGone).toBe(true);
    expect(asks(main)).toBe(0);
  });
});

it('goes at once with nothing unsaved', () => {
  app.quit();
  expect(hasQuit).toBe(true);
  expect(asks(main)).toBe(0);
});

describe('a window of its own', () => {
  let own: FakeWindow;

  beforeEach(() => {
    says(main, CHANNEL.windowOpen, JSON.stringify({ kind: 'project', projectId: 'p' }), 'Shop');
    own = windowAt(1);
    says(own, CHANNEL.ready);
  });

  it('asks its page before it closes, and stays when that says so', () => {
    own.close();
    expect(asks(own)).toBe(1);
    says(own, CHANNEL.windowAnswer, false);
    expect(own.isGone).toBe(false);
    own.close();
    says(own, CHANNEL.windowAnswer, true);
    expect(own.isGone).toBe(true);
    expect(main.isGone).toBe(false);
  });

  it('is settled first when the app quits, then the main one; one that stays keeps both', async () => {
    main.webContents.isHeld = true;
    app.quit();
    expect([asks(own), asks(main)]).toEqual([1, 0]);
    says(own, CHANNEL.windowAnswer, false);
    await settle();
    expect([own.isGone, main.isGone, asks(main)]).toEqual([false, false, 0]);

    app.quit();
    says(own, CHANNEL.windowAnswer, true);
    await settle();
    expect(own.isGone).toBe(true);
    expect([main.isGone, asks(main)]).toEqual([false, 1]);
    answers(main, true);
    expect(hasQuit).toBe(true);
  });

  it('closes with the others when the computer in use is about to change, and says when one stayed', async () => {
    const { webContents: page } = main;
    const closeAll = () => asked.get(CHANNEL.windowsClose)?.({ sender: page, senderFrame: page.mainFrame });
    const stays = closeAll();
    says(own, CHANNEL.windowAnswer, false);
    expect(await stays).toBe(false);
    const goes = closeAll();
    says(own, CHANNEL.windowAnswer, true);
    expect(await goes).toBe(true);
    expect(main.isGone).toBe(false);
  });
});
