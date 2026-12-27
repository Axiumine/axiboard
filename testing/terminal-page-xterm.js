// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// The fake xterm and addons of the terminals' page (terminal-page.js): each logs what is done to it.

/** @import { KeyEvent, SearchResult, SearchOptions, HandlerKind } from './terminal-page-types' */

/** Puts the fake xterm and its addons on `win`; the terminals made are returned.
 * @param {import('jsdom').DOMWindow} win
 * @param {Document} document
 * @param {(...entry: unknown[]) => unknown} note */
function installXterm(win, document, note) {
  let terminalCount = 0;
  /** @type {Terminal[]} */
  const terminals = [];
  class FakeAddon {
    constructor(/** @type {string} */ name, /** @type {unknown[]} */ ...args) {
      /** @type {string} */ this.__fake = name;
      /** @type {unknown[]} */ this.args = args;
      note('new ' + name, ...args);
    }
    activate() {
      note(this.__fake + '.activate');
    }
    dispose() {
      note(this.__fake + '.dispose');
    }
  }
  class FitAddon extends FakeAddon {
    constructor() {
      super('FitAddon');
      /** @type {{ cols: number, rows: number }} */ this.dims = { cols: 100, rows: 30 };
    }
    proposeDimensions() {
      note('FitAddon.proposeDimensions');
      return this.dims;
    }
    fit() {
      note('FitAddon.fit');
    }
  }
  // Three matches for any query but 'none'; with decorations on, each search says which one is current (onDidChangeResults).
  class SearchAddon extends FakeAddon {
    constructor() {
      super('SearchAddon');
      /** @type {((result: SearchResult) => void)[]} */
      this.__listeners = [];
      /** @type {number} */ this.__index = -1;
    }
    get onDidChangeResults() {
      return (/** @type {(result: SearchResult) => void} */ listener) => {
        this.__listeners.push(listener);
        return {
          dispose: () => {
            this.__listeners = this.__listeners.filter((l) => l !== listener);
          },
        };
      };
    }
    __fire(/** @type {string} */ q, /** @type {SearchOptions | undefined} */ o) {
      const count = q === 'none' ? 0 : 3;
      if (!count) this.__index = -1;
      if (o && o.decorations) for (const l of this.__listeners) l({ resultIndex: this.__index, resultCount: count });
    }
    findNext(/** @type {string} */ q, /** @type {SearchOptions | undefined} */ o) {
      note('SearchAddon.findNext', q, o);
      this.__index = o && o.incremental ? Math.max(this.__index, 0) : (this.__index + 1) % 3;
      this.__fire(q, o);
      return q !== 'none';
    }
    findPrevious(/** @type {string} */ q, /** @type {SearchOptions | undefined} */ o) {
      note('SearchAddon.findPrevious', q, o);
      this.__index = (this.__index + 2) % 3;
      this.__fire(q, o);
      return q !== 'none';
    }
    clearDecorations() {
      note('SearchAddon.clearDecorations');
      this.__index = -1;
    }
  }
  let webglCount = 0;
  class WebglAddon extends FakeAddon {
    constructor() {
      super(`WebglAddon#${++webglCount}`);
      /** @type {(() => void)[]} */
      this.lossHandlers = [];
    }
    /** @override @param {Terminal} [terminal] */
    activate(terminal) {
      note(this.__fake + '.activate');
      /** @type {Element | undefined} */
      const element = Reflect.get(Object(terminal), 'element');
      const screen = element && element.querySelector('.xterm-screen');
      if (screen) {
        const canvas = document.createElement('canvas');
        const name = this.__fake;
        const getExtension = (/** @type {string} */ ext) => (ext === 'WEBGL_lose_context' ? { loseContext: () => note(name + ' context lost (freed)') } : null);
        Object.assign(canvas, { getContext: (/** @type {string} */ kind) => (kind === 'webgl2' ? { getExtension } : null) });
        screen.appendChild(canvas);
        this.canvas = canvas;
      }
    }
    /** @param {() => void} fn */
    onContextLoss(fn) {
      this.lossHandlers.push(fn);
      return { dispose() {} };
    }
    loseContext() {
      this.lossHandlers.forEach((fn) => fn());
    }
    /** @override */
    dispose() {
      note(this.__fake + '.dispose');
      this.canvas?.remove();
    }
  }
  class Terminal {
    /** @param {{ rows?: number } & Record<string, unknown>} options */
    constructor(options) {
      /** @type {string} */ this.__fake = `term#${++terminalCount}`;
      /** @type {Record<string, unknown>} */ this.options = { ...options };
      /** @type {{ activate(terminal: Terminal): void, dispose(): void }[]} */
      this.addons = [];
      /** @type {Record<number, unknown>} */
      this.osc = {};
      /** @type {Record<HandlerKind, ((value: unknown) => void)[]>} */
      this.handlers = { data: [], resize: [], title: [], scroll: [] };
      /** @type {unknown[]} */
      this.linkProviders = [];
      /** @type {string} */ this.selection = '';
      /** @type {{ active: { viewportY: number, baseY: number, length: number, getLine(): undefined } }} */ this.buffer = { active: { viewportY: 0, baseY: 0, length: 0, getLine: () => undefined } };
      /** @type {{ activeVersion: string }} */ this.unicode = { activeVersion: '6' };
      /** @type {number} */ this.cols = 80;
      /** @type {number | undefined} */ this.rows = options.rows;
      const self = this;
      /** @type {{ registerOscHandler(code: number, fn: unknown): { dispose(): unknown } }} */ this.parser = {
        registerOscHandler(/** @type {number} */ code, /** @type {unknown} */ fn) {
          note(self.__fake + '.registerOscHandler', code);
          self.osc[code] = fn;
          return { dispose: () => note(self.__fake + '.osc dispose', code) };
        },
      };
      terminals.push(this);
      note('new Terminal', this.__fake, options);
    }
    /** @param {{ __fake?: string, activate(terminal: Terminal): void, dispose(): void }} addon */
    loadAddon(addon) {
      note(this.__fake + '.loadAddon', addon.__fake || '[addon]');
      this.addons.push(addon);
      addon.activate(this);
    }
    /** @param {Element} container */
    open(container) {
      note(this.__fake + '.open', container);
      const el = document.createElement('div');
      el.className = 'xterm';
      el.innerHTML = '<div class="xterm-screen"></div><textarea class="xterm-helper-textarea"></textarea>';
      container.appendChild(el);
      // xterm's own types make `element` read-only: the fake sets it on itself, as a plain assignment would.
      Object.assign(this, { element: el });
    }
    /** @param {(event: KeyEvent) => unknown} fn */
    attachCustomKeyEventHandler(fn) {
      note(this.__fake + '.attachCustomKeyEventHandler');
      this.keyHandler = fn;
    }
    on(/** @type {HandlerKind} */ kind, /** @type {(value: unknown) => void} */ fn) {
      this.handlers[kind].push(fn);
      return {
        dispose: () => {
          note(this.__fake + '.dispose on' + kind);
          this.handlers[kind] = this.handlers[kind].filter((f) => f !== fn);
        },
      };
    }
    onData(/** @type {(value: unknown) => void} */ fn) {
      return this.on('data', fn);
    }
    onResize(/** @type {(value: unknown) => void} */ fn) {
      return this.on('resize', fn);
    }
    onTitleChange(/** @type {(value: unknown) => void} */ fn) {
      return this.on('title', fn);
    }
    onScroll(/** @type {(value: unknown) => void} */ fn) {
      return this.on('scroll', fn);
    }
    /** @param {unknown} provider */
    registerLinkProvider(provider) {
      note(this.__fake + '.registerLinkProvider');
      this.linkProviders.push(provider);
      return { dispose: () => note(this.__fake + '.linkProvider dispose') };
    }
    write(/** @type {unknown} */ data, /** @type {(() => void) | undefined} */ cb) {
      note(this.__fake + '.write', data);
      if (cb) cb();
    }
    resize(/** @type {number} */ cols, /** @type {number} */ rows) {
      note(this.__fake + '.resize', cols, rows);
      this.cols = cols;
      this.rows = rows;
      this.handlers.resize.forEach((fn) => fn({ cols, rows }));
    }
    focus() {
      note(this.__fake + '.focus');
    }
    scrollToBottom() {
      note(this.__fake + '.scrollToBottom');
    }
    /** @param {number} n */
    scrollLines(n) {
      note(this.__fake + '.scrollLines', n);
    }
    /** @param {number} n */
    scrollToLine(n) {
      note(this.__fake + '.scrollToLine', n);
    }
    hasSelection() {
      return !!this.selection;
    }
    getSelection() {
      return this.selection;
    }
    dispose() {
      note(this.__fake + '.dispose');
      for (const addon of [...this.addons].reverse()) addon.dispose();
    }
    // Test drivers, not xterm's.
    /** @param {unknown} data */
    type(data) {
      this.handlers.data.forEach((fn) => fn(data));
    }
    /** @param {string} text */
    title(text) {
      this.handlers.title.forEach((fn) => fn(text));
    }
    /** @param {Partial<KeyEvent>} event */
    key(event) {
      /** @type {KeyEvent} */
      const e = { type: 'keydown', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, keyCode: 0, isComposing: false, ...event };
      e.prevented = false;
      e.preventDefault = () => {
        e.prevented = true;
      };
      if (!this.keyHandler) throw new TypeError('terminal-page: no key handler');
      const result = this.keyHandler(e);
      return { result, prevented: e.prevented, handled: !!e._handled };
    }
  }
  class WebLinksAddon extends FakeAddon {
    constructor(/** @type {unknown} */ handler, /** @type {unknown} */ options) {
      super('WebLinksAddon', handler, options);
    }
  }
  class UnicodeGraphemesAddon extends FakeAddon {
    constructor() {
      super('UnicodeGraphemesAddon');
    }
  }
  Object.assign(win, {
    Terminal,
    FitAddon: { FitAddon },
    WebLinksAddon: { WebLinksAddon },
    SearchAddon: { SearchAddon },
    UnicodeGraphemesAddon: { UnicodeGraphemesAddon },
    WebglAddon: { WebglAddon },
  });
  return terminals;
}

module.exports = { installXterm };
