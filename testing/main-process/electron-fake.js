// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// A stand-in for the `electron` module, enough for src/main/main.ts and the
// modules it wires to start and run under plain Node (the harness in boot.js).
// Everything the app does to Electron is recorded, so a test reads it back.
const { EventEmitter } = require('events');
const path = require('path');

/**
 * An object that answers any method it does not have with a recording no-op, so a module's rarely used call never crashes a test.
 * @template {object} T
 * @param {T} target
 * @param {import('./types').Calls} calls
 * @param {string} label
 * @returns {T}
 */
function lenient(target, calls, label) {
  return new Proxy(target, {
    get(obj, key, /** @type {unknown} */ receiver) {
      if (key in obj || typeof key === 'symbol' || key === 'then') return Reflect.get(obj, key, receiver);
      return (/** @type {unknown[]} */ ...args) => {
        calls.push([`${label}.${String(key)}`, ...args]);
      };
    },
  });
}

/** The web contents of a window: what main sends it is in `sent`. */
class FakeWebContents extends EventEmitter {
  /**
   * @param {{ next: number }} ids
   * @param {import('./types').Calls} calls
   */
  constructor(ids, calls) {
    super();
    /** @type {number} */
    this.id = ++ids.next;
    /** @type {unknown[][]} */
    this.sent = [];
    /** @type {string} */
    this.url = 'file:///app/index.html';
    /** @type {string[]} */
    this.scripts = [];
    /** @type {boolean} */
    this.destroyed = false;
    /** @type {string} */
    this.type = 'window';
    /** @type {((details: { url: string; frameName: string }) => { action: string; overrideBrowserWindowOptions?: import('./types').BrowserWindowConstructorOptions }) | null} */
    this.openHandler = null;
    return lenient(this, calls, 'webContents');
  }
  send(/** @type {string} */ channel, /** @type {unknown[]} */ ...args) {
    this.sent.push([channel, ...args]);
  }
  getURL() {
    return this.url;
  }
  getType() {
    return this.type;
  }
  isDestroyed() {
    return this.destroyed;
  }
  executeJavaScript(/** @type {string} */ code) {
    this.scripts.push(code);
    return Promise.resolve();
  }
  setWindowOpenHandler(/** @type {NonNullable<FakeWebContents['openHandler']>} */ handler) {
    this.openHandler = handler;
  }
}

/**
 * The part of the electron module main uses: one fresh set for each boot.
 * @param {import('./types').ElectronSetup} setup
 */
function createElectron({ platform, packaged, userData, appPath, calls = [] }) {
  const ids = { next: 0 };
  /** @type {BrowserWindow[]} */
  const windows = [];
  class BrowserWindow extends EventEmitter {
    /** @type {BrowserWindow | null | undefined} */
    static focused = null;
    /** @type {BrowserWindow | null | undefined} */
    static fromContents = null;

    /** @param {import('./types').BrowserWindowConstructorOptions} options */
    constructor(options) {
      super();
      /** @type {import('./types').BrowserWindowConstructorOptions} */
      this.options = options;
      /** @type {{ x: number; y: number; width: number; height: number }} */
      this.bounds = { x: 10, y: 20, width: options.width || 800, height: options.height || 600 };
      /** @type {{ minimized: boolean; destroyed: boolean; fullScreen: boolean; visible: boolean }} */
      this.state = { minimized: false, destroyed: false, fullScreen: false, visible: true };
      /** @type {FakeWebContents} */
      this.webContents = new FakeWebContents(ids, calls);
      /** @type {string[]} */
      this.loaded = [];
      /** @type {number} */
      this.setBoundsCalls = 0;
      const proxy = lenient(this, calls, 'window');
      windows.push(proxy);
      return proxy;
    }
    static fromWebContents() {
      return BrowserWindow.fromContents ? BrowserWindow.fromContents : null;
    }
    static getFocusedWindow() {
      return BrowserWindow.focused || null;
    }
    static getAllWindows() {
      return windows.filter((w) => !w.state.destroyed);
    }
    loadFile(/** @type {string} */ file) {
      this.loaded.push(file);
      return Promise.resolve();
    }
    loadURL(/** @type {string} */ url) {
      this.loaded.push(url);
      return Promise.resolve();
    }
    isDestroyed() {
      return this.state.destroyed;
    }
    isMinimized() {
      return this.state.minimized;
    }
    isFullScreen() {
      return this.state.fullScreen;
    }
    isVisible() {
      return this.state.visible;
    }
    getBounds() {
      return { ...this.bounds };
    }
    setBounds(/** @type {BrowserWindow['bounds']} */ bounds) {
      this.bounds = { ...bounds };
      this.setBoundsCalls += 1;
    }
    hide() {
      this.state.visible = false;
    }
    show() {
      this.state.visible = true;
    }
    close() {
      this.emit('close', { preventDefault() {} });
      this.destroy();
    }
    destroy() {
      if (this.state.destroyed) return;
      this.state.destroyed = true;
      this.emit('closed');
    }
  }
  /** @type {unknown[][]} */
  const dialogCalls = [];
  /** @type {import('./types').FakeDialog} */
  const dialog = {
    calls: dialogCalls,
    answer: 0,
    showMessageBox: async (...args) => {
      dialogCalls.push(['showMessageBox', ...args]);
      return { response: dialog.answer };
    },
    showMessageBoxSync: (...args) => {
      dialogCalls.push(['showMessageBoxSync', ...args]);
      return dialog.answer;
    },
    showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
  };
  /** @type {import('./types').FakeMenu} */
  const menu = { template: null, built: null };
  const Menu = {
    buildFromTemplate: (/** @type {import('./types').FakeMenuItem[]} */ template) => {
      menu.built = template;
      return { template };
    },
    setApplicationMenu: (/** @type {import('./types').FakeMenu['template']} */ value) => {
      menu.template = value;
    },
  };
  /** @type {Record<string, string>} */
  const paths = {
    userData,
    temp: path.join(userData, '..', 'tmp'),
    home: path.join(userData, '..', 'home'),
  };
  /** @type {Promise<unknown>[]} */
  const readyRuns = [];
  /** @type {import('./types').FakeApp} */
  const app = Object.assign(new EventEmitter(), {
    name: 'axiboard',
    isPackaged: packaged,
    focused: 0,
    quits: 0,
    userData,
    getVersion: () => '9.9.9',
    getName: () => 'axiboard',
    getPreferredSystemLanguages: () => ['it-IT', 'en-US'],
    getPath: (/** @type {string} */ name) => paths[name] || path.join(userData, name),
    setPath: (/** @type {string} */ name, /** @type {string} */ value) => {
      paths[name] = value;
    },
    getAppPath: () => appPath,
    setAboutPanelOptions: (/** @type {Parameters<import('./types').FakeApp['setAboutPanelOptions']>[0]} */ options) => {
      app.about = options;
    },
    setAppUserModelId: (/** @type {string} */ id) => {
      app.userModelId = id;
    },
    quit: () => {
      app.quits += 1;
    },
    exit: () => {},
    focus: (/** @type {Parameters<import('./types').FakeApp['focus']>[0]} */ options) => {
      app.focused += 1;
      app.focusOptions = options;
    },
    whenReady: () => ({
      then(/** @type {() => unknown} */ onReady, /** @type {((error: unknown) => unknown) | undefined} */ onError) {
        const run = Promise.resolve().then(onReady, onError);
        readyRuns.push(run);
        return run;
      },
    }),
  });
  const nativeTheme = Object.assign(new EventEmitter(), { themeSource: 'system', shouldUseDarkColors: false });
  /** @type {import('./types').FakeProtocol} */
  const protocol = {
    handled: {},
    schemes: null,
    registerSchemesAsPrivileged(schemes) {
      protocol.schemes = schemes;
    },
    handle(scheme, fn) {
      protocol.handled[scheme] = fn;
    },
  };
  const safeStorage = {
    encryptString: (/** @type {string} */ text) => Buffer.from(`enc:${text}`),
    decryptString: (/** @type {Buffer} */ buffer) => buffer.toString().replace(/^enc:/, ''),
  };
  /** A system notification, with what was done to it. */
  class Notification extends EventEmitter {
    static isSupported() {
      return true;
    }
    /** @param {{ title?: string; body?: string }} options */
    constructor(options) {
      super();
      /** @type {{ title?: string; body?: string }} */
      this.options = options;
      /** @type {boolean} */
      this.shown = false;
      /** @type {boolean} */
      this.closed = false;
    }
    show() {
      this.shown = true;
    }
    close() {
      this.closed = true;
    }
  }
  /** @type {import('./types').ListedContents[]} */
  const allContents = [];
  const screen = { displays: [{ bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 } }] };
  /** @type {string[]} */
  const opened = [];
  const electron = {
    app,
    BrowserWindow,
    clipboard: lenient({}, calls, 'clipboard'),
    dialog,
    globalShortcut: { register: () => true, unregister() {} },
    ipcMain: { handle() {}, on() {}, removeHandler() {}, removeAllListeners() {} },
    Menu,
    nativeTheme,
    net: { fetch: async (/** @type {unknown} */ url, /** @type {unknown} */ init) => ({ url, init, ok: true }) },
    Notification,
    powerMonitor: Object.assign(new EventEmitter(), { getSystemIdleTime: () => 0 }),
    powerSaveBlocker: { start: () => 7, stop: () => {}, isStarted: () => false },
    protocol,
    safeStorage,
    screen: Object.assign(screen, {
      getAllDisplays() {
        return screen.displays;
      },
      getPrimaryDisplay() {
        return screen.displays[0];
      },
      getDisplayNearestPoint() {
        return screen.displays[0];
      },
      getCursorScreenPoint() {
        return { x: 0, y: 0 };
      },
    }),
    session: { fromPartition: () => lenient({}, calls, 'session'), defaultSession: lenient({}, calls, 'defaultSession') },
    shell: {
      opened,
      openExternal: async (/** @type {string} */ url) => {
        opened.push(url);
      },
      openPath: async (/** @type {string} */ file) => {
        opened.push(file);
        return '';
      },
    },
    ShareMenu: class {},
    systemPreferences: { getMediaAccessStatus: () => 'granted', askForMediaAccess: async () => true },
    utilityProcess: {
      fork: () => {
        throw new Error('no process here');
      },
    },
    webContents: { getAllWebContents: () => allContents, fromId: (/** @type {number} */ id) => allContents.find((c) => c.id === id) || null },
    autoUpdater: new EventEmitter(),
  };
  return { electron, app, protocol, dialog, windows, readyRuns, menu, allContents, platform, FakeWebContents, ids, calls };
}

module.exports = { createElectron, lenient };
