// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The fake xterm and addons of the app's page (app-page.js).
/** @import { AppPage, AppWindow, PageState, SnapOptions } from './app-page-types' */
/** @import { Golden, PageWindow, NormalizeOptions } from '../types' */

// ---- xterm and its addons: fakes that keep a log ----

/** @typedef {(...args: unknown[]) => unknown} Listener */

/** @param {(line: string) => void} note */
function xtermFakes(note) {
  let count = 0;
  /** @type {Terminal[]} */ const terminals = [];
  const noop = () => undefined;
  const disposable = () => ({ dispose: noop });
  class Addon {
    constructor(/** @type {string} */ name) {
      /** @type {string} */ this.__name = name;
    }
    activate() {}
    dispose() {}
  }
  class FitAddon extends Addon {
    constructor() {
      super('FitAddon');
    }
    proposeDimensions() {
      return { cols: 100, rows: 30 };
    }
    fit() {}
  }
  class SearchAddon extends Addon {
    constructor() {
      super('SearchAddon');
    }
    findNext() {
      return true;
    }
    findPrevious() {
      return true;
    }
    clearDecorations() {}
  }
  class WebglAddon extends Addon {
    constructor() {
      super('WebglAddon');
    }
    onContextLoss() {
      return disposable();
    }
  }
  class Terminal {
    constructor(/** @type {{ rows?: number } | undefined} */ options) {
      /** @type {string} */ this.__id = `term#${++count}`;
      /** @type {{ rows?: number }} */ this.options = { ...options };
      /** @type {number} */ this.cols = 80;
      /** @type {number} */ this.rows = (options && options.rows) || 24;
      /** @type {{ active: { viewportY: number, baseY: number, length: number, getLine(): undefined } }} */ this.buffer = { active: { viewportY: 0, baseY: 0, length: 0, getLine: () => undefined } };
      /** @type {{ activeVersion: string }} */ this.unicode = { activeVersion: '6' };
      /** @type {{ registerOscHandler(): { dispose(): unknown } }} */ this.parser = { registerOscHandler: () => disposable() };
      /** @type {Record<'data' | 'resize' | 'title' | 'scroll', Listener[]>} */ this.handlers = { data: [], resize: [], title: [], scroll: [] };
      terminals.push(this);
      note(`${this.__id} created`);
      // Anything the fake does not know is a no-op, so a script that calls more of xterm than it needs here still runs.
      return new Proxy(this, { get: (target, prop, /** @type {unknown} */ receiver) => (prop in target || typeof prop !== 'string' || prop === 'then' ? Reflect.get(target, prop, receiver) : noop) });
    }
    loadAddon(/** @type {{ activate(terminal: Terminal): void }} */ addon) {
      addon.activate(this);
    }
    open(/** @type {Element} */ container) {
      const el = container.ownerDocument.createElement('div');
      el.className = 'xterm';
      el.innerHTML = '<div class="xterm-screen"></div><textarea class="xterm-helper-textarea"></textarea>';
      container.appendChild(el);
      // xterm's own types make these two read-only: the fake sets them on itself, as a plain assignment would.
      Object.assign(this, { element: el, textarea: el.querySelector('textarea') });
    }
    attachCustomKeyEventHandler(/** @type {Listener} */ fn) {
      this.keyHandler = fn;
    }
    onData(/** @type {Listener} */ fn) {
      this.handlers.data.push(fn);
      return disposable();
    }
    onResize(/** @type {Listener} */ fn) {
      this.handlers.resize.push(fn);
      return disposable();
    }
    onTitleChange(/** @type {Listener} */ fn) {
      this.handlers.title.push(fn);
      return disposable();
    }
    onScroll(/** @type {Listener} */ fn) {
      this.handlers.scroll.push(fn);
      return disposable();
    }
    registerLinkProvider() {
      return disposable();
    }
    write(/** @type {string} */ data, /** @type {() => void} */ done) {
      note(`${this.__id} write ${JSON.stringify(data)}`);
      if (done) done();
    }
    resize(/** @type {number} */ cols, /** @type {number} */ rows) {
      this.cols = cols;
      this.rows = rows;
      this.handlers.resize.forEach((fn) => fn({ cols, rows }));
    }
    focus() {
      note(`${this.__id} focus`);
    }
    hasSelection() {
      return false;
    }
    getSelection() {
      return '';
    }
    dispose() {
      note(`${this.__id} disposed`);
    }
  }
  return {
    terminals,
    globals: {
      Terminal,
      FitAddon: { FitAddon },
      WebLinksAddon: {
        WebLinksAddon: class extends Addon {
          constructor() {
            super('WebLinksAddon');
          }
        },
      },
      SearchAddon: { SearchAddon },
      UnicodeGraphemesAddon: {
        UnicodeGraphemesAddon: class extends Addon {
          constructor() {
            super('UnicodeGraphemesAddon');
          }
        },
      },
      WebglAddon: { WebglAddon },
    },
  };
}

module.exports = { xtermFakes };
