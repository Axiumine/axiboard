// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// A stand-in for the `electron` module, enough for src/main/main.ts and the
// modules it wires to start and run under plain Node (the harness in boot.js).
// Everything the app does to Electron is recorded, so a test reads it back.
const { EventEmitter } = require('events');
const path = require('path');

/** An object that answers any method it does not have with a recording no-op, so a module's rarely used call never crashes a test. */
function lenient(target, calls, label) {
  return new Proxy(target, {
    get(obj, key, receiver) {
      if (key in obj || typeof key === 'symbol' || key === 'then') return Reflect.get(obj, key, receiver);
      return (...args) => { calls.push([`${label}.${String(key)}`, ...args]); };
    },
  });
}

/** The web contents of a window: what main sends it is in `sent`. */
class FakeWebContents extends EventEmitter {
  constructor(ids, calls) {
    super();
    this.id = ++ids.next;
    this.sent = [];
    this.url = 'file:///app/index.html';
    this.scripts = [];
    this.destroyed = false;
    this.type = 'window';
    this.openHandler = null;
    return lenient(this, calls, 'webContents');
  }
  send(channel, ...args) { this.sent.push([channel, ...args]); }
  getURL() { return this.url; }
  getType() { return this.type; }
  isDestroyed() { return this.destroyed; }
  executeJavaScript(code) { this.scripts.push(code); return Promise.resolve(); }
  setWindowOpenHandler(handler) { this.openHandler = handler; }
}

/** The part of the electron module main uses: one fresh set for each boot. */
function createElectron({ platform, packaged, userData, appPath, lock = true, calls = [] }) {
  const ids = { next: 0 };
  const windows = [];
  class BrowserWindow extends EventEmitter {
    constructor(options) {
      super();
      this.options = options;
      this.bounds = { x: 10, y: 20, width: options.width || 800, height: options.height || 600 };
      this.state = { minimized: false, destroyed: false, fullScreen: false, visible: true };
      this.webContents = new FakeWebContents(ids, calls);
      this.loaded = [];
      this.setBoundsCalls = 0;
      const proxy = lenient(this, calls, 'window');
      windows.push(proxy);
      return proxy;
    }
    static fromWebContents() { return BrowserWindow.fromContents ? BrowserWindow.fromContents : null; }
    static getFocusedWindow() { return BrowserWindow.focused || null; }
    static getAllWindows() { return windows.filter((w) => !w.state.destroyed); }
    loadFile(file) { this.loaded.push(file); return Promise.resolve(); }
    loadURL(url) { this.loaded.push(url); return Promise.resolve(); }
    isDestroyed() { return this.state.destroyed; }
    isMinimized() { return this.state.minimized; }
    isFullScreen() { return this.state.fullScreen; }
    isVisible() { return this.state.visible; }
    getBounds() { return { ...this.bounds }; }
    setBounds(bounds) { this.bounds = { ...bounds }; this.setBoundsCalls += 1; }
    hide() { this.state.visible = false; }
    show() { this.state.visible = true; }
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
  const dialogCalls = [];
  const dialog = {
    calls: dialogCalls,
    answer: 0,
    showMessageBox: async (...args) => { dialogCalls.push(['showMessageBox', ...args]); return { response: dialog.answer }; },
    showMessageBoxSync: (...args) => { dialogCalls.push(['showMessageBoxSync', ...args]); return dialog.answer; },
    showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
  };
  const menu = { template: null, built: null };
  const Menu = {
    buildFromTemplate: (template) => { menu.built = template; return { template }; },
    setApplicationMenu: (value) => { menu.template = value; },
  };
  const paths = {
    userData,
    temp: path.join(userData, '..', 'tmp'),
    home: path.join(userData, '..', 'home'),
  };
  const app = Object.assign(new EventEmitter(), {
    name: 'axiboard',
    isPackaged: packaged,
    focused: 0,
    quits: 0,
    userData,
    getVersion: () => '9.9.9',
    getName: () => 'axiboard',
    getPath: (name) => paths[name] || path.join(userData, name),
    setPath: (name, value) => { paths[name] = value; },
    getAppPath: () => appPath,
    setAboutPanelOptions: (options) => { app.about = options; },
    setAppUserModelId: (id) => { app.userModelId = id; },
    requestSingleInstanceLock: () => lock,
    quit: () => { app.quits += 1; },
    exit: () => {},
    focus: (options) => { app.focused += 1; app.focusOptions = options; },
  });
  const readyRuns = [];
  app.whenReady = () => ({
    then(onReady, onError) {
      const run = Promise.resolve().then(onReady, onError);
      readyRuns.push(run);
      return run;
    },
  });
  const nativeTheme = Object.assign(new EventEmitter(), { themeSource: 'system', shouldUseDarkColors: false });
  const protocol = { handled: {}, schemes: null, registerSchemesAsPrivileged(schemes) { protocol.schemes = schemes; }, handle(scheme, fn) { protocol.handled[scheme] = fn; } };
  const safeStorage = {
    encryptString: (text) => Buffer.from(`enc:${text}`),
    decryptString: (buffer) => buffer.toString().replace(/^enc:/, ''),
  };
  /** A system notification: `made` has each one built, with what was done to it. */
  class Notification extends EventEmitter {
    static made = [];
    static isSupported() { return true; }
    constructor(options) {
      super();
      this.options = options;
      this.shown = false;
      this.closed = false;
      Notification.made.push(this);
    }
    show() { this.shown = true; }
    close() { this.closed = true; }
  }
  const allContents = [];
  const electron = {
    app,
    BrowserWindow,
    clipboard: lenient({}, calls, 'clipboard'),
    dialog,
    ipcMain: { handle() {}, on() {}, removeHandler() {}, removeAllListeners() {} },
    Menu,
    nativeTheme,
    net: { fetch: async (url, init) => ({ url, init, ok: true }) },
    Notification,
    powerMonitor: Object.assign(new EventEmitter(), { getSystemIdleTime: () => 0 }),
    powerSaveBlocker: { start: () => 7, stop: () => {}, isStarted: () => false },
    protocol,
    safeStorage,
    screen: { displays: [{ bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 } }], getAllDisplays() { return electron.screen.displays; }, getPrimaryDisplay() { return electron.screen.displays[0]; } },
    session: { fromPartition: () => lenient({}, calls, 'session'), defaultSession: lenient({}, calls, 'defaultSession') },
    shell: { opened: [], openExternal: async (url) => { electron.shell.opened.push(url); }, openPath: async (file) => { electron.shell.opened.push(file); return ''; } },
    ShareMenu: class {},
    webContents: { getAllWebContents: () => allContents, fromId: (id) => allContents.find((c) => c.id === id) || null },
    autoUpdater: new EventEmitter(),
  };
  return { electron, app, protocol, dialog, windows, readyRuns, menu, allContents, platform, FakeWebContents, ids, calls };
}

module.exports = { createElectron, lenient };
