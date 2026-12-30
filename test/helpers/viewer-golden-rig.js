// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How test/viewer*-golden.test.js load the viewer pages, their fake api and what a snapshot holds.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const golden = require('../../testing/golden');
const { viewerScript } = require('../../testing/viewer-classic');
const { terminalScript } = require('../../testing/terminal-classic');

const { loadLegacy, expectGolden } = golden;
const skip = golden.missingDeps(['jsdom']) || false;
const DIR = path.join(__dirname, '..', '..', 'testing', 'golden', 'r4', '__goldens__');
const check = (name, value) => expectGolden(name, value, { dir: DIR });

/** The index page pieces: the tags of index.html the viewer needs. */
const INDEX_SCRIPTS = ['action-icons.js', 'icons.js', 'jsonc-parser-bundle.js', 'markdown-links.js'];

// The viewers' part of islands-index.js (the terminal zoom, then installViewer, views/viewer/install.ts),
// run where that tag runs, before the page's legacy body scripts: the whole
// bundle would start every other island's work too.
const loadIndex = (opts) =>
  loadLegacy({
    // primitives: false: the goldens were captured before the harness ran the UI
    // primitives (bindScrollingTabs…) on index pages; the viewer's input stays the same.
    page: 'index',
    scripts: INDEX_SCRIPTS,
    primitives: false,
    ...opts,
    beforeScripts: (env) => {
      const context = env.dom.getInternalVMContext();
      // islands-index.js installs the terminal zoom (RF5, was terminal-zoom.js) before the viewers.
      require('node:vm').runInContext(terminalScript({ install: ['installTerminalZoom'] }), context);
      require('node:vm').runInContext(viewerScript({ install: ['installViewer'] }), context);
      if (opts?.beforeScripts) opts.beforeScripts(env);
    },
  });

// ── Stand-ins for what the bundles give ─────────────────────────────────────
const LINE_WRAPPING = { lineWrapping: true };

/**
 * The editor globals the viewer calls, drawing into the element they get and
 * logging their calls: `log` (taken by shot()), `editors` (every editor made;
 * `.view.type(text)` types into it) and `urls` (object URLs made and revoked).
 */
function makeStubs() {
  const log = [];
  const editors = [];
  const rec = (fn, detail) => log.push({ fn, ...detail });
  const marked = require('marked').marked;
  marked.setOptions({ breaks: true, gfm: true });

  function docOf(text) {
    const starts = [0];
    for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
    const lineAt = (pos) => {
      let n = 0;
      while (n + 1 < starts.length && starts[n + 1] <= pos) n++;
      const from = starts[n];
      const to = n + 1 < starts.length ? starts[n + 1] - 1 : text.length;
      return { number: n + 1, from, to, length: to - from };
    };
    return { toString: () => text, length: text.length, lines: starts.length, lineAt, line: (n) => lineAt(starts[Math.max(0, Math.min(n, starts.length) - 1)]) };
  }

  function createCodeEditor(parent, opts = {}) {
    const el = parent.ownerDocument.createElement('div');
    el.className = 'stub-editor';
    el.setAttribute('data-file', opts.filename || '');
    el.setAttribute('data-lang', opts.language || '');
    parent.appendChild(el);
    let text = opts.doc ?? '';
    let head = 0;
    let wrap = !!opts.wrap;
    const paint = () => {
      el.textContent = text;
      el.setAttribute('data-wrap', String(wrap));
      el.setAttribute('data-cursor', String(head));
    };
    const view = {
      dom: el,
      scrollDOM: el,
      _wrapCompartment: { reconfigure: (extension) => ({ wrapExtension: extension }) },
      get state() {
        return { doc: docOf(text), selection: { main: { head } } };
      },
      dispatch(spec = {}) {
        let changed = false;
        if (spec.changes) {
          const { from = 0, to = text.length, insert = '' } = spec.changes;
          const next = text.slice(0, from) + insert + text.slice(to);
          changed = next !== text;
          text = next;
        }
        if (spec.selection) head = spec.selection.head ?? spec.selection.anchor ?? head;
        for (const effect of [].concat(spec.effects || [])) {
          if ('wrapExtension' in effect) {
            wrap = effect.wrapExtension === LINE_WRAPPING;
            rec('wrap', { on: wrap });
          }
        }
        paint();
        if (changed) opts.onChange?.();
      },
      requestMeasure() {},
      focus() {},
      destroy() {
        rec('destroyEditor', { file: opts.filename || '' });
        el.remove();
      },
      /** Test helper: the user types `next` as the whole text. */
      type(next) {
        text = next;
        paint();
        opts.onChange?.();
      },
      text: () => text,
    };
    paint();
    rec('createCodeEditor', {
      filename: opts.filename,
      language: opts.language,
      wrap: !!opts.wrap,
      file: opts.file ?? null,
      changeMarks: !!opts.changeMarks,
      hooks: Object.keys(opts.hooks || {}).sort(),
      docLength: text.length,
    });
    editors.push({ view, opts, el });
    return view;
  }

  const globals = {
    marked,
    JsoncParser: require('jsonc-parser'),
    CMEditorView: { lineWrapping: LINE_WRAPPING },
    createCodeEditor,
    cmGetText: (view) => view.text(),
    cmSetText: (view, text) => {
      if (view.text() !== text) view.dispatch({ changes: { insert: text } });
    },
    cmNormalizeEol: (text, eol = '\n') => String(text).replace(/\r\n?|\n/g, eol),
    cmSetChangeBase: (view, base) => rec('cmSetChangeBase', { base }),
    cmSyntaxCheck: (file, text) => {
      // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- a fixed ending of a file name, with nothing repeated
      if (!/\.json$/.test(file)) return null;
      try {
        JSON.parse(text);
        return { errors: 0, warnings: 0, first: '' };
      } catch (error) {
        return { errors: 1, warnings: 0, first: error.name };
      }
    },
    cmOpenSearch: (view, options) => {
      rec('cmOpenSearch', { replace: !!options?.replace });
      return true;
    },
    cmOpenGotoLine: () => {
      rec('cmOpenGotoLine');
      return true;
    },
    cmRunEditorKeys: (view, event) => {
      rec('cmRunEditorKeys', { key: event.key });
      return true;
    },
    cmCreatePreviewFind: () => ({
      open: () => rec('previewFind.open'),
      close: () => rec('previewFind.close'),
      refresh: () => rec('previewFind.refresh'),
      findNext: (dir) => rec('previewFind.next', { dir }),
    }),
    createUnifiedMergeViewer: (host, original, modified, { filename: file, ...options }) => {
      const el = host.ownerDocument.createElement('div');
      el.className = 'stub-merge';
      el.setAttribute('data-file', file);
      el.setAttribute('data-read-only', String(!!options?.readOnly));
      el.textContent = `disk: ${original} | mine: ${modified}`;
      host.appendChild(el);
      rec('createUnifiedMergeViewer', { original, modified, file });
      return {
        destroy: () => {
          rec('destroyMerge');
          el.remove();
        },
      };
    },
  };

  /** Object URLs, a scrollTop that sticks and the measures of headings, before the page's scripts. */
  function prepare(env, { navigatorPlatform = 'Linux x86_64' } = {}) {
    const win = env.window;
    let nextUrl = 0;
    win.URL.createObjectURL = (blob) => {
      const url = `blob:demo-${++nextUrl}`;
      rec('createObjectURL', { url, type: blob.type, size: blob.size });
      return url;
    };
    win.URL.revokeObjectURL = (url) => rec('revokeObjectURL', { url });
    Object.defineProperty(win.navigator, 'platform', { value: navigatorPlatform, configurable: true });
    // A frame's window: it takes what is posted to it, and the log says what.
    const frames = new WeakMap();
    Object.defineProperty(win.HTMLIFrameElement.prototype, 'contentWindow', {
      configurable: true,
      get() {
        if (!frames.has(this)) {
          frames.set(this, {
            postMessage: (message, origin, transfer) =>
              rec('postMessage', {
                frame: this.title,
                type: message.type,
                bytes: Array.from(new Uint8Array(message.buffer)),
                origin,
                transferred: (transfer || []).length,
              }),
          });
        }
        return frames.get(this);
      },
    });
    const tops = new WeakMap();
    Object.defineProperty(win.Element.prototype, 'scrollTop', {
      configurable: true,
      get() {
        return tops.get(this) || 0;
      },
      set(value) {
        tops.set(this, value);
      },
    });
    // Headings sit 100px apart, in document order, whatever the layout (jsdom has none).
    win.Element.prototype.getBoundingClientRect = function () {
      const headings = [...this.ownerDocument.querySelectorAll('h1,h2,h3,h4,h5,h6')];
      const at = headings.indexOf(this);
      const anchor = at < 0 && this.closest?.('.markdown-preview') && this.matches('[id], a[name]');
      const below = at < 0 ? 0 : (at + 1) * 100;
      const top = anchor ? 1000 : below;
      return { top, bottom: top + 20, left: 0, right: 0, width: 0, height: 20, x: 0, y: top };
    };
  }

  return { log, editors, globals, prepare, last: () => editors[editors.length - 1] };
}

/**
 * A fake window.api (recording, with canned results) whose `platform` is a plain
 * string, as the preload's is: `setPlatform` changes it.
 */
function makeApi(results, platform = 'darwin') {
  const fake = golden.createFakeApi({ results });
  const state = { platform };
  const api = new Proxy(fake.api, { get: (target, prop) => (prop === 'platform' ? state.platform : Reflect.get(target, prop)) });
  return {
    ...fake,
    api,
    setPlatform: (value) => {
      state.platform = value;
    },
  };
}

/** What the main process answers to the viewer. */
function viewerResults({ files = {}, drafts = {}, links = {}, ...more } = {}) {
  return {
    readFileForPanel: (file) => Promise.resolve(files[file] ?? { ok: false, error: `ENOENT: no such file, open '${file}'` }),
    saveFileForPanel: () => Promise.resolve({ ok: true }),
    getDraft: (file) => drafts[file] ?? null,
    setDraft: () => ({ ok: true }),
    getFileChangeBase: () => Promise.resolve({ ok: true, base: null }),
    getWindowOnTop: () => Promise.resolve(false),
    openFileExternally: () => Promise.resolve({ ok: true }),
    shareFile: () => Promise.resolve({ ok: true }),
    revealFile: () => Promise.resolve({ ok: true }),
    openFileWindow: () => Promise.resolve(true),
    resolveDocumentLink: (link) => Promise.resolve(links[link] ?? null),
    ...more,
  };
}

const compact = (object) => Object.fromEntries(Object.entries(object).filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length)));

/** A snapshot of `root` with the api calls, the editor log and what the page did on the side (taken, so the next one starts clean). */
function shot(w, root, more = {}) {
  const { legacy, stubs } = w;
  return legacy.snapshot(root, {
    extra: compact({
      title: legacy.document.title,
      editor: stubs.log.splice(0),
      dialogs: legacy.dialogs.splice(0),
      clipboard: legacy.clipboard.splice(0),
      opened: legacy.opened.splice(0),
      storage: legacy.localStorage.dump(),
      ...more,
    }),
  });
}

/** Finished with a window: nothing the page did went wrong. */
function done(w) {
  const errors = w.legacy.errors.map((error) => error.message);
  w.legacy.close();
  assert.deepEqual(errors, [], 'the page logged errors');
}

const text = (content, extra = {}) => ({ ok: true, content, ...extra });
const DEMO = '/home/user/demo-shop';

module.exports = { loadLegacy, skip, check, loadIndex, makeStubs, makeApi, viewerResults, compact, shot, done, text, DEMO };
