// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// A jsdom page for the sidebar attached and detached (R21): one page across two windows, as
// legacy sidebar-bridge.js (listener mirroring, lookups, menu/dialog routing by `lastIn`,
// confirm/alert), sidebar-undock.js (the detached window, its rail and buttons, pin, redock,
// OPENERS), files-drop.js (the drop zone) and sidebar-tips.js (tab tooltips) give it, and as the
// rewrite gives it once those scripts are gone. Driven only through DOM events, page globals,
// window.api events and localStorage, so the same scenarios (window-scenarios.js,
// drop-scenarios.js, tips-scenarios.js) run before and after the conversion
// (test/sidebar-window-golden.test.js).
//
// TWO MODES, chosen here:
//  a) legacy (default while legacy/sidebar-undock.js exists): the four classic scripts load in the
//     order of index.html: sidebar-bridge.js early; the stand-ins; icons.js and utils.js;
//     files-drop.js, sidebar-tips.js; sidebar-undock.js last.
//  b) converted (legacy/sidebar-undock.js gone, or env R21_WINDOW_CONVERTED=1): in the place of
//     sidebar-undock.js a single call `loadConverted(win)` (window-converted.js) installs the
//     rewrite on the page, after the stand-ins and the real icons.js / utils.js.
//
// THE SECOND WINDOW. window.open('about:blank', 'axiboard-sidebar') (the call the legacy
// bridge takes before main.js replaces it) returns a second jsdom window (`makeChild`): its own
// JSDOM, an empty about:blank page without a doctype (so document.compatMode is BackCompat until
// the page writes its own), same-origin enough for nodes to move between the two documents (jsdom
// adopts a node when it is appended to another document). jsdom implements document.open(),
// write() and close() itself, so the page's `target.write('<!DOCTYPE html>...')` runs as it does
// in a browser; nothing is emulated there. What jsdom lacks, the child gets here: `closed`,
// recorded confirm/alert, a stylesheet <link> that loads (or fails, or never answers) on demand
// (jsdom never fetches), and a scroll reset when a node is moved into it (browsers reset the
// scroll of an element that leaves the tree; jsdom keeps scrollTop, so the harness resets it
// after the move, in the child's appendChild and the main window's ChildNode.before).
//
// The page is index-like: #app-container with the sidebar's markup of index.html (the tab strip
// with its data-tip / data-window tabs, #sidebar-collapse-btn, the lists, #sidebar-drop-overlay),
// #sidebar-resize-handle and #main; in head a stylesheet <link>, <style data-app-theme-vars> and a
// <style>; attributes on <html> and classes on <body>. The SVG icons of the markup are shortened.
// What app.js, the lists and the viewers give the page are stand-ins that record what they were
// called with (`log`): closeContextMenu, closeTaskPopover, closeSessionsViewPopover,
// hideSessionHoverPreview, openDroppedFiles and the OPENERS (openSession, launchNewSession,
// launchTerminalSession, forkSession, selectProject, openPlan, openFileHere, showJsonlViewer,
// openSettingsViewer, openProcessViewer, showStatsPage).
const fs = require('node:fs');
const path = require('node:path');

process.env.TZ = 'UTC';

const DESKTOP = path.resolve(__dirname, '../../..');
const LEGACY_DIR = path.join(DESKTOP, 'src/renderer/legacy');
const { legacyOrClassic } = require('../../classic/pages'), { loadPage } = require('../r18a/page-helpers');
const GOLDENS = path.join(__dirname, '__goldens__');

const ICON = '<svg width="18" height="18" viewBox="0 0 24 24"><path d="M0 0"/></svg>';
const PAGE = `<!doctype html><html lang="en" data-app-theme="dark" data-platform="mac"><head><meta charset="UTF-8"><title>Axiboard</title>
<link rel="stylesheet" href="app-theme.css">
<style data-app-theme-vars>:root { --bg: #111; }</style>
<style>#sidebar { width: 260px; }</style>
</head><body class="platform-mac theme-dark">
<div id="app-container">
<div id="sidebar">
  <button id="sidebar-expand-btn" title="Show sidebar">${ICON}</button>
  <div id="sidebar-header">
    <div id="sidebar-tabs">
      <div class="sidebar-pages">
        <!-- These open a page or a window instead of changing the sidebar. -->
        <button class="sidebar-tab" id="task-manager-tab" data-tip="Task Manager" data-window="task-manager" aria-label="Task Manager"></button>
        <button class="sidebar-tab" data-tab="stats" data-tip="Stats" data-window="stats" aria-label="Stats">${ICON}</button>
        <button class="sidebar-tab" id="global-settings-btn" data-tip="Global settings" aria-label="Global settings"></button>
        <button id="remote-access-devices-btn" type="button" aria-label="Mobile devices" title="Mobile devices">${ICON}<span class="remote-access-count"></span></button>
      </div>
      <div class="sidebar-lists">
        <button class="sidebar-tab" data-tab="projects" data-tip="Projects" aria-label="Projects">${ICON}</button>
        <button class="sidebar-tab active" data-tab="sessions" data-tip="Sessions" aria-label="Sessions">${ICON}</button>
        <button class="sidebar-tab" data-tab="plans" data-tip="Plans" aria-label="Plans">${ICON}</button>
        <button class="sidebar-tab" data-tab="memory" data-tip="Files" aria-label="Files">${ICON}</button>
        <button id="sidebar-collapse-btn" title="Hide sidebar">${ICON}</button>
      </div>
    </div>
  </div>
  <div id="search-bar"><input id="search-input" type="text" placeholder="Search sessions..."></div>
  <div id="sidebar-content"><div class="session-row" data-id="s1">First session</div><div class="session-row" data-id="s2">Second session</div></div>
  <div id="projects-content" style="display:none;"><div class="project-row">Alpha</div></div>
  <div id="sidebar-drop-overlay" hidden>
    <div class="sidebar-drop-half" data-drop="here">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/></svg>
      <span class="sidebar-drop-title">Open here</span>
      <span class="sidebar-drop-hint">In the Files tab's editor</span>
    </div>
    <div class="sidebar-drop-half" data-drop="window">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3h7v7"/><path d="M21 3l-9 9"/><path d="M19 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5"/></svg>
      <span class="sidebar-drop-title">Open in new window</span>
      <span class="sidebar-drop-hint">An editor of its own</span>
    </div>
  </div>
</div>
<div id="sidebar-resize-handle"></div>
<div id="main"><div id="placeholder"><p>Select a session from the sidebar to begin.</p></div></div>
</div>
<input id="elsewhere">
SCRIPTS
</body></html>`;

/** The openers sidebar-undock.js wraps (name → takes the keyboard), and the other stand-ins. */
/** @type {import('./types').OpenerName[]} */ const OPENERS = ['openSession', 'launchNewSession', 'launchTerminalSession', 'forkSession', 'selectProject', 'openPlan', 'openFileHere', 'showJsonlViewer', 'openSettingsViewer', 'openProcessViewer', 'showStatsPage'];
const MENU_CLOSERS = ['closeContextMenu', 'closeTaskPopover', 'closeSessionsViewPopover', 'hideSessionHoverPreview'];

/** 'legacy' | 'converted': see the header. */
function mode() {
  if (process.env.R21_WINDOW_CONVERTED === '1') return 'converted';
  return fs.existsSync(legacyOrClassic(LEGACY_DIR, 'sidebar-undock.js')) ? 'legacy' : 'converted';
}

/** True while the legacy scripts are the code under test: the goldens are written then. */
const legacyWindowPage = () => mode() === 'legacy';

/**
 * @typedef {object} WindowPageOptions
 * @property {Record<string, string>} [localStorage]
 * @property {boolean} [onTop]  getSidebarWindowOnTop's answer (default false)
 * @property {boolean} [popupBlocked]  window.open returns null
 * @property {'load'|'error'|'never'} [styles]  what a stylesheet <link> copied into the sidebar's window does (default 'load')
 * @property {number} [childWidth]  the sidebar window's innerWidth (default 360)
 * @property {boolean} [noFiles]  the Files tab's openDroppedFiles is missing
 */

/**
 * Loads the page, with the sidebar's scripts, and returns it with its drivers.
 * @param {typeof import('../index')} golden  the golden harness (testing/golden)
 * @param {WindowPageOptions} [opts]
 */
async function loadWindowPage(golden, opts = {}) {
  const m = mode();
  const REAL = ['session-config.js', 'icons.js', 'utils.js'];
  const tags = m === 'legacy'
    ? ['sidebar-bridge.js', ...REAL, 'files-drop.js', 'sidebar-tips.js', 'sidebar-undock.js'].map(n => `<script src="${n}"></script>`)
    : [...REAL.map(n => `<script src="${n}"></script>`), '<script>__loadConverted()</script>'];
  const html = PAGE.replace('SCRIPTS', tags.join('\n'));

  /** What the stand-ins and the windows recorded since the last snapshot. */
  /** @type {string[]} */ const log = [];
  /** @type {{ in: import('./types').Where, type: string, message: string }[]} */ const dialogs = [];
  /** @type {{ url: string, target: string | null }[]} */ const opens = [];
  /** @type {string[]} */ const heard = [];
  /** @type {import('./types').SidebarWindow[]} */ const children = [];
  /** @type {import('./types').WindowState} */
  const state = { resizes: 0, pinRefused: false, onTop: !!opts.onTop, styles: opts.styles || 'load', popupBlocked: !!opts.popupBlocked, flags: { focusVisible: false } };
  /** @type {Map<string, {target: string, type: string, fn: (event: Event) => void, options?: boolean | AddEventListenerOptions | undefined, stop: () => void}>} */
  const listeners = new Map();

  /** @type {(value: unknown) => value is unknown[]} */
  const isList = Array.isArray;
  /** What a stand-in logs of an argument. @param {unknown} v @returns {string} */
  const fmt = v => {
    if (v === null) return 'null';
    if (v === undefined) return 'undefined';
    if (typeof v === 'function') return 'fn';
    if (typeof v === 'string') return JSON.stringify(v);
    if (typeof v !== 'object') return String(v);
    /** @type {import('./types').Logged} */
    const o = v;
    if (typeof o.nodeType === 'number') return `<${o.localName}${o.id ? '#' + o.id : ''}>`;
    if (isList(o)) return `[${o.map(fmt).join(', ')}]`;
    return JSON.stringify(golden.cloneArg(o));
  };
  /** @type {import('./types').Recorder} */
  const rec = (name, fn) => (...args) => {
    log.push(`${name}(${args.map(fmt).join(', ')})`);
    return fn ? fn(...args) : undefined;
  };

  /** @type {import('./types').MainWindow} */ let w;
  /** @type {import('./types').SidebarEnv<import('./types').MainWindow>} */ let env;

  /** Which of the two windows a window, document or node belongs to. @param {Parameters<import('./types').WindowPage['whereOf']>[0]} t */
  const whereOf = t => {
    if (!t) return null;
    const child = children[children.length - 1];
    const doc = t.nodeType === 9 ? t : t.ownerDocument || null;
    if (t === w || t === w.document || (doc && doc === w.document)) return 'main';
    if (child && (t === child || t === child.document || (doc && doc === child.document))) return 'child';
    return 'other';
  };

  /** The tip is as wide as its content (jsdom lays nothing out). */
  const tipWidth = {
    configurable: true,
    /** @this {Element} @returns {number} */
    get() { return this.classList && this.classList.contains('sidebar-tip') ? (this.classList.contains('with-action') ? 150 : 100) : 0; },
  };
  /** A browser resets the scroll of what leaves the tree: here, of what is moved into another window or back. @param {import('../r18a/types').PageElement | null} node */
  const resetScroll = node => {
    if (!node || node.nodeType !== 1) return;
    for (const e of [node, ...node.querySelectorAll('*')]) if (e.scrollTop) e.scrollTop = 0;
  };

  /** The sidebar's window: its own JSDOM (see the header). */
  const makeChild = () => {
    // Required by its resolved path: the window jsdom's declared types give knows none of the sidebar's globals.
    /** @type {{ JSDOM: new (html: string, options: { url: string, runScripts: 'outside-only', pretendToBeVisual: boolean }) => { window: import('./types').SidebarWindow } }} */
    const { JSDOM } = require(require.resolve('jsdom'));
    const dom = new JSDOM('<html><head></head><body></body></html>', { url: 'about:blank', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    Object.defineProperty(win, 'closed', { value: false, writable: true, configurable: true });
    Object.defineProperty(win, 'innerWidth', { value: opts.childWidth ?? 360, writable: true, configurable: true });
    Object.defineProperty(win, 'confirm', { value: (/** @type {unknown} */ message) => { dialogs.push({ in: 'child', type: 'confirm', message: String(message ?? '') }); return true; }, writable: true, configurable: true });
    Object.defineProperty(win, 'alert', { value: (/** @type {unknown} */ message) => { dialogs.push({ in: 'child', type: 'alert', message: String(message ?? '') }); }, writable: true, configurable: true });
    // jsdom never fetches a stylesheet: a <link> copied in loads, fails or waits, as the scenario says.
    const styles = new win.MutationObserver(changes => {
      for (const change of changes) {
        for (const node of change.addedNodes) {
          if (node.nodeType !== 1 || node.localName !== 'link') continue;
          if (state.styles === 'never') continue;
          const type = state.styles;
          Promise.resolve().then(() => node.dispatchEvent(new win.Event(type)));
        }
      }
    });
    styles.observe(win.document, { childList: true, subtree: true });
    Object.defineProperty(win.HTMLElement.prototype, 'offsetWidth', tipWidth);
    const append = win.Node.prototype.appendChild;
    Object.defineProperty(win.Node.prototype, 'appendChild', {
      configurable: true, writable: true,
      /** @this {Node} @param {import('../r18a/types').PageElement} node */
      value(node) { const r = append.call(this, node); resetScroll(node); return r; },
    });
    return win;
  };

  env = await loadPage({
    html,
    url: 'http://localhost/index.html',
    primitives: false,
    localStorage: opts.localStorage || {},
    results: {
      getSidebarWindowOnTop: () => Promise.resolve(state.onTop),
      setSidebarWindowOnTop: (/** @type {boolean} */ on) => { state.onTop = state.pinRefused ? false : !!on; return Promise.resolve(state.onTop); },
      closeSidebarWindow: () => { closeChild(); return Promise.resolve(); },
      getPathForFile: (/** @type {import('./types').DroppedFile | null} */ file) => {
        if (file && file.boom) throw new Error('no path');
        return file && file.path ? file.path : '';
      },
    },
    beforeScripts: (/** @type {import('./types').SidebarEnv<import('./types').MainWindow>} */ page) => {
      w = page.window;
      Object.defineProperty(w, 'innerWidth', { value: 1000, writable: true, configurable: true });
      // The page's own window.open: the bridge takes it before main.js replaces it.
      w.open = (/** @type {string} */ url, /** @type {string} */ target) => {
        opens.push({ url: String(url), target: target ?? null });
        if (state.popupBlocked) return null;
        const child = makeChild();
        children.push(child);
        return child;
      };
      for (const name of ['confirm', 'alert']) {
        Object.defineProperty(w, name, {
          configurable: true, writable: true,
          value: (/** @type {unknown} */ message) => { dialogs.push({ in: 'main', type: name, message: String(message ?? '') }); return true; },
        });
      }
      // Geometry jsdom does not lay out: the tip is as wide as its content (a window button adds to it).
      Object.defineProperty(w.HTMLElement.prototype, 'offsetWidth', tipWidth);
      // A browser resets the scroll of what leaves the tree: here, of what the page moves back into the main window.
      const before = w.Element.prototype.before;
      Object.defineProperty(w.Element.prototype, 'before', {
        configurable: true, writable: true,
        /** @this {Element} @param {import('../r18a/types').PageElement[]} nodes */
        value(...nodes) {
          before.apply(this, nodes);
          for (const node of nodes) resetScroll(node);
        },
      });
      // A page-level probe, added before the bridge wraps addEventListener: it hears the main window only.
      w.addEventListener('resize', () => { state.resizes++; });
      // The Files tab's, the menus', the openers' stand-ins (app.js and the lists give them the real page).
      const stand = (/** @type {string} */ name, /** @type {(...args: unknown[]) => unknown} */ fn) => Object.defineProperty(w, name, { value: fn, configurable: true, writable: true, enumerable: true });
      for (const name of MENU_CLOSERS) stand(name, rec(name));
      for (const name of OPENERS) stand(name, rec(name));
      if (!opts.noFiles) stand('openDroppedFiles', rec('openDroppedFiles'));
      w.__loadConverted = () => require('./window-converted').loadConverted(w);
    },
  });
  // The window beforeScripts was given: read again here, where the type checker sees it assigned.
  w = env.window;

  function closeChild() {
    const child = children[children.length - 1];
    if (!child || child.closed) return;
    child.closed = true;
    child.dispatchEvent(new child.Event('pagehide'));
  }

  /** The live element of a selector, in either document (this page's, then the sidebar window's). @param {string} selector */
  const el = selector => {
    const child = children[children.length - 1];
    const found = w.document.querySelector(selector) || (child && !child.closed ? child.document.querySelector(selector) : null);
    if (!found) throw new Error(`window page: nothing matches ${selector}`);
    return found;
  };
  /** @param {'main'|'child'} where */
  const winOf = where => {
    const win = where === 'child' ? children[children.length - 1] : w;
    if (!win) throw new Error('window page: no sidebar window');
    return win;
  };

  /** @type {import('./types').WindowPage} */
  const page = {
    env, w, log, heard, children, state, whereOf, el,
    /** The sidebar's window; none before the first detach. */
    child: () => winOf('child'),
    click: (/** @type {string|Element} */ s) => env.click(typeof s === 'string' ? el(s) : s),
    run: fn => env.run(fn),
    tick: (/** @type {number} */ ms) => env.tick(ms),
    emit: (/** @type {string} */ m, /** @type {unknown[]} */ ...a) => env.emit(m, ...a),
    /** Detaches by the strip's button, the styles loading as `opts.styles` says. */
    detach: () => env.click(el('#sidebar-detach-btn')),
    /** Brings it back by the same button. */
    redock: () => env.click(el('#sidebar-detach-btn')),
    /** The user closes the sidebar's window behind the page's back. */
    userClosesChild: async () => { closeChild(); await env.settle(); },
    /**
     * Any event, created in the window it is dispatched in. `target`: 'window', 'document', 'body' or an element.
     * @param {'main'|'child'} where
     * @param {'window'|'document'|'body'|Element} target
     * @param {string} type
     * @param {import('./types').EventFields} [init]
     * @param {import('./types').EventKind} [ctor]
     */
    fire: async (where, target, type, init = {}, ctor = 'Event') => {
      const win = winOf(where);
      const t = target === 'window' ? win : target === 'document' ? win.document : target === 'body' ? win.document.body : target;
      const event = new (win[ctor])(type, { bubbles: true, cancelable: true, ...init });
      await env.run(() => { t.dispatchEvent(event); });
      return event;
    },
    /**
     * A drag event of a file (or of something else: `types`) over a target, with a dataTransfer of its own.
     * Returns what the page did to the event.
     * @param {'main'|'child'} where
     * @param {'window'|'document'|'body'|Element} target
     * @param {string} type
     * @param {import('./types').DragInit} [init]
     */
    drag: async (where, target, type, init = {}) => {
      const { clientY = 0, types = ['Files'], files = [] } = init;
      const win = winOf(where);
      const t = target === 'window' ? win : target === 'document' ? win.document : target === 'body' ? win.document.body : target;
      const event = new win.MouseEvent(type, { bubbles: true, cancelable: true, clientY });
      const dt = { types, files, dropEffect: 'none' };
      Object.defineProperty(event, 'dataTransfer', { value: dt });
      await env.run(() => { t.dispatchEvent(event); });
      return { prevented: event.defaultPrevented, dropEffect: dt.dropEffect };
    },
    /** A press (pointerdown by default) in a window: where the user last worked. @param {'main'|'child'} where @param {'pointerdown'|'keydown'|'contextmenu'} [type] */
    press: (where, type = 'pointerdown') => page.fire(where, 'body', type, {}, type === 'keydown' ? 'KeyboardEvent' : 'MouseEvent'),
    /**
     * A listener of the page that hears both windows: added as the page's modules add one since R21b part 2,
     * through listenOnBothWindows (views/sidebar/page-lookups.ts); it records `label@window` in `heard` for
     * each event it hears.
     * @param {string} label
     * @param {'window'|'document'} target
     * @param {string} type
     * @param {boolean | AddEventListenerOptions} [options]
     */
    listen: (label, target, type, options) => {
      const fn = function (/** @type {Event} */ event) { heard.push(`${label} ${type}@${whereOf(event.currentTarget)}`); };
      /** @type {AddEventListenerOptions} */ const opts = typeof options === 'boolean' ? { capture: options } : (options || {});
      return env.run(win => {
        if (opts.signal?.aborted) return;
        const stop = win.__pageWindows.listenOnBothWindows(target, type, fn, opts);
        opts.signal?.addEventListener('abort', stop, { once: true });
        listeners.set(label, { target, type, fn, options, stop });
      });
    },
    /** Removes it again (its unsubscribe). @param {string} label */
    unlisten: (label) => {
      const entry = listeners.get(label);
      if (!entry) throw new Error(`window page: no listener ${label}`);
      return env.run(() => entry.stop());
    },
    /** What `selector` matches in the sidebar's window's or the main one, with its window. @param {string} selector */
    where: selector => {
      const main = w.document.documentElement.querySelector(selector);
      const child = children[children.length - 1]?.document.querySelector(selector) ?? null;
      return main ? 'main' : child ? 'child' : null;
    },
    /** A rectangle for an element's getBoundingClientRect. @param {Element} element @param {Partial<Record<'left' | 'top' | 'width' | 'height', number>>} r */
    stubRect: (element, r) => {
      const full = { left: 0, top: 0, width: 0, height: 0, ...r };
      Object.defineProperty(element, 'getBoundingClientRect', {
        configurable: true, writable: true,
        value: () => ({ ...full, right: full.left + full.width, bottom: full.top + full.height, x: full.left, y: full.top }),
      });
    },
    /** The matches(':focus-visible') of an element answers `visible` (jsdom has no such selector). @param {Element} element @param {() => boolean} visible */
    stubFocusVisible: (element, visible) => {
      const matches = element.matches.bind(element);
      Object.defineProperty(element, 'matches', { configurable: true, writable: true, value: (/** @type {string} */ s) => (s === ':focus-visible' ? visible() : matches(s)) });
    },
    /** The brief picture of a body: its direct children as tag#id.class. @param {Document} doc */
    outline: doc => [...doc.body.children].filter(c => c.localName !== 'script').map(c => `${c.localName}${c.id ? '#' + c.id : ''}${c.classList.length ? '.' + [...c.classList].sort().join('.') : ''}`),
    /**
     * One step: the label, and what the page shows now. `html: 'full'` (default) has the normalized
     * <html> of the main window and of the sidebar's window; 'none' only a brief outline of both
     * bodies; `parts`: selectors, each with the window it is in and its normalized HTML.
     * @param {string} label
     * @param {import('./types').SnapMore} [more]
     */
    snap: (label, more = {}) => {
      // An icon is one line: its size and the start of its first path say which it is.
      const squeeze = (/** @type {string} */ text) => text.replace(/^( *)<svg ([^>]*)>\n[\s\S]*?\n\1<\/svg>$/gm, (/** @type {string} */ _all, /** @type {string} */ pad, /** @type {string} */ attrs) => {
        const d = /<path d="([^"]{0,16})/.exec(_all);
        const size = /(?:^| )width="(\d+)"/.exec(attrs);
        return `${pad}<svg size="${size ? size[1] : ''}" d="${d ? d[1] : ''}"></svg>`;
      });
      const norm = (/** @type {Node | null} */ node) => squeeze(golden.normalizeHtml(node, { skip: 'script' }));
      const child = children[children.length - 1];
      /** @type {import('./types').WindowStep} */
      const out = { step: label };
      const mode = more.html || 'full';
      if (mode === 'full') {
        out.mainHtml = norm(w.document.documentElement);
        if (child) out.childHtml = norm(child.document.documentElement);
      } else {
        out.mainBody = page.outline(w.document);
        if (child) out.childBody = page.outline(child.document);
      }
      out.sidebarIn = page.where('#sidebar');
      if (child) {
        out.child = {
          title: child.document.title,
          doctype: child.document.doctype ? child.document.doctype.name : null,
          compatMode: child.document.compatMode,
          closed: !!child.closed,
        };
      }
      if (more.parts) {
        out.parts = {};
        for (const selector of more.parts) {
          const at = page.where(selector);
          const found = at === 'main' ? w.document.querySelector(selector) : at === 'child' ? child?.document.querySelector(selector) ?? null : null;
          out.parts[selector] = at ? { in: at, html: norm(found) } : null;
        }
      }
      out.storage = env.localStorage.getItem('sidebarDetached');
      out.calls = env.fake.take();
      out.resizes = state.resizes;
      /** @type {['log' | 'dialogs' | 'opens' | 'heard', unknown[]][]} */
      const recorded = [['log', log], ['dialogs', dialogs], ['opens', opens], ['heard', heard]];
      for (const [key, list] of recorded) {
        if (list.length) out[key] = list.splice(0);
      }
      return { ...out, ...(more.extra || {}) };
    },
  };
  return page;
}

/**
 * Loads the page, runs `body(page, add)` (add(label, more) takes a step: page.snap) and closes it.
 * A scenario's result is { steps, errors }: the steps, and what jsdom reported as errors.
 * @param {typeof import('../index')} golden
 * @param {WindowPageOptions} opts
 * @param {(page: import('./types').WindowPage, add: import('./types').AddStep) => Promise<void>} body
 */
async function runScenario(golden, opts, body) {
  const page = await loadWindowPage(golden, opts);
  /** @type {object[]} */
  const steps = [];
  const add = (/** @type {string} */ label, /** @type {import('./types').SnapMore} */ more = {}) => { steps.push(page.snap(label, more)); };
  try {
    await body(page, add);
    return { steps, errors: page.env.errors.map(e => String(e && e.message || e)) };
  } finally {
    page.env.close();
    for (const child of page.children) { try { child.close(); } catch { /* already gone */ } }
  }
}

module.exports = { runScenario, loadWindowPage, legacyWindowPage, GOLDENS, OPENERS, MENU_CLOSERS, mode };
