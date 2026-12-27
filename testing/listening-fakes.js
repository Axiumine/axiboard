// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Electron's windows, screens and power, made up for the tests of the microphone.
const { EventEmitter } = require('node:events');

const SCREENS = [{ workArea: { x: 0, y: 25, width: 1440, height: 875 } }, { workArea: { x: 1440, y: 0, width: 1920, height: 1000 } }];

/** @typedef {{ x: number, y: number, width: number, height: number }} Rectangle */

function fakeElectron() {
  /** @type {OpenedWindow[]} */
  const all = [];
  /** @type {OpenedWindow[]} */
  const made = [];
  const app = new EventEmitter();
  let pointer = { x: 10, y: 10 };

  class OpenedWindow extends EventEmitter {
    /** @type {unknown[][]} */
    calls = [];
    /** @type {unknown[][]} */
    sent = [];
    file = '';
    /** @type {Record<string, unknown>} */
    options;
    isShown = false;
    /** The app is hidden, and all of its windows with it. */
    isAppHidden = false;
    /** @type {Rectangle} */
    bounds = { x: 0, y: 0, width: 0, height: 0 };
    isGone = false;
    contents = new EventEmitter();
    /** @type {() => { action: string }} */
    openWindow = () => ({ action: 'allow' });
    webContents = Object.assign(this.contents, {
      /** @param {unknown[]} args */
      send: (...args) => {
        this.sent = [...this.sent, args];
      },
      isDestroyed: () => this.isDestroyed(),
      getType: () => 'window',
      /** @param {() => { action: string }} handler */
      setWindowOpenHandler: (handler) => {
        this.openWindow = handler;
      },
    });

    /** @param {Record<string, unknown>} options */
    constructor(options) {
      super();
      this.options = options;
      all.push(this);
      app.emit('browser-window-created', {}, this);
    }

    static getAllWindows() {
      return [...all];
    }

    /** @param {string} file */
    async loadFile(file) {
      this.file = file;
    }
    /** @param {unknown[]} args */
    setAlwaysOnTop(...args) {
      this.calls = [...this.calls, ['setAlwaysOnTop', ...args]];
    }
    /** @param {unknown[]} args */
    setVisibleOnAllWorkspaces(...args) {
      this.calls = [...this.calls, ['setVisibleOnAllWorkspaces', ...args]];
    }
    /** @param {Rectangle} bounds */
    setBounds(bounds) {
      this.calls = [...this.calls, ['setBounds', bounds]];
      this.bounds = bounds;
    }
    getBounds() {
      return this.bounds;
    }
    /** On the Mac it shows the whole app again. */
    showInactive() {
      this.calls = [...this.calls, ['showInactive']];
      this.isShown = true;
      this.isAppHidden = false;
    }
    isVisible() {
      return this.isShown && !this.isAppHidden;
    }
    getNativeWindowHandle() {
      return Buffer.from([7, 0, 0, 0, 0, 0, 0, 0]);
    }
    hide() {
      this.isShown = false;
    }
    isDestroyed() {
      return this.isGone;
    }
    destroy() {
      if (this.isGone) return;
      this.isGone = true;
      this.isShown = false;
      all.splice(all.indexOf(this), 1);
      this.emit('closed');
    }
  }

  /** The window that listens is one of these; those of the rest of the app are not. */
  class ListeningFake extends OpenedWindow {
    /** @param {Record<string, unknown>} options */
    constructor(options) {
      super(options);
      made.push(this);
    }
  }

  const screen = {
    getCursorScreenPoint: () => pointer,
    /** @param {{ x: number }} point */
    getDisplayNearestPoint: ({ x }) => SCREENS[x < 1440 ? 0 : 1],
  };
  return {
    windows: made,
    /** @param {{ x: number, y: number }} at */
    pointer: (at) => {
      pointer = at;
    },
    openWindow: () => new OpenedWindow({}),
    deps: { app, BrowserWindow: ListeningFake, screen, appPaths: { page: (/** @type {string} */ name) => `/app/renderer/${name}`, preload: () => '/app/preload.js' }, log: { error: () => {} } },
  };
}

module.exports = { fakeElectron };
