// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Golden snapshots of the file viewer (R4), captured from the legacy code in
// jsdom before it is ported to TypeScript/React: the file in its own window
// (file-window.html + file-window.js), the editor tabs, the file actions menu,
// the JSON reader and the viewer toolbar. Each scenario writes one golden
// ({html, calls} of the harness plus the stub editor's log, alerts, clipboard
// and storage) into testing/golden/r4/__goldens__/; the ported code, loaded the
// same way, must give the same output.
//
// How the code under test is loaded is in ONE place: FILE_WINDOW and
// INDEX_SCRIPTS just below. The goldens were captured from the legacy tags
// (viewer-toolbar.js, json-reader.js, viewer-panel.js, editor-tabs.js,
// file-actions.js, file-window.js; git history has the capture); the pages now
// run the islands bundles (src/renderer/views/viewer), built in memory.
//
// The CodeMirror bundle is not loaded: makeStubs() stands in for the editor
// globals (a visible <div class="stub-editor"> and a log of the calls).
//
// Run: node testing/run-node-tests.mjs test/viewer-golden.test.js
//      UPDATE_GOLDENS=1 ... writes the goldens again.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const golden = require('../testing/golden');
const { viewerScript } = require('../testing/viewer-classic');
const { terminalScript } = require('../testing/terminal-classic');

const { loadLegacy, expectGolden } = golden;
const skip = golden.missingDeps(['jsdom']) || false;
const DIR = path.join(__dirname, '..', 'testing', 'golden', 'r4', '__goldens__');
const check = (name, value) => expectGolden(name, value, { dir: DIR });

// ── How the code is loaded (the one place to change) ────────────────────────
/** The file window page: all its tags run (codemirror-bundle.js is denied by the harness). */
const FILE_WINDOW = { page: 'file-window', islands: true };
/** The index page pieces: the tags of index.html the viewer needs. */
const INDEX_SCRIPTS = [
  'action-icons.js', 'icons.js', 'jsonc-parser-bundle.js',
  'markdown-links.js',
];
const loadFileWindow = (file, opts) => loadLegacy({
  ...FILE_WINDOW, ...opts, url: `http://localhost/file-window.html?file=${encodeURIComponent(file)}`,
});
// The viewers' part of islands-index.js (the terminal zoom, then installViewer, views/viewer/install.ts),
// run where that tag runs, before the page's legacy body scripts: the whole
// bundle would start every other island's work too.
const loadIndex = opts => loadLegacy({
  // primitives: false: the goldens were captured before the harness ran the UI
  // primitives (bindScrollingTabs…) on index pages; the viewer's input stays the same.
  page: 'index', scripts: INDEX_SCRIPTS, primitives: false, ...opts,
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
    const lineAt = pos => {
      let n = 0;
      while (n + 1 < starts.length && starts[n + 1] <= pos) n++;
      const from = starts[n];
      const to = n + 1 < starts.length ? starts[n + 1] - 1 : text.length;
      return { number: n + 1, from, to, length: to - from };
    };
    return { toString: () => text, length: text.length, lines: starts.length, lineAt, line: n => lineAt(starts[Math.max(0, Math.min(n, starts.length) - 1)]) };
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
      _wrapCompartment: { reconfigure: extension => ({ wrapExtension: extension }) },
      get state() { return { doc: docOf(text), selection: { main: { head } } }; },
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
          if ('wrapExtension' in effect) { wrap = effect.wrapExtension === LINE_WRAPPING; rec('wrap', { on: wrap }); }
        }
        paint();
        if (changed) opts.onChange?.();
      },
      requestMeasure() {},
      focus() {},
      destroy() { rec('destroyEditor', { file: opts.filename || '' }); el.remove(); },
      /** Test helper: the user types `next` as the whole text. */
      type(next) { text = next; paint(); opts.onChange?.(); },
      text: () => text,
    };
    paint();
    rec('createCodeEditor', {
      filename: opts.filename, language: opts.language, wrap: !!opts.wrap, file: opts.file ?? null,
      changeMarks: !!opts.changeMarks, hooks: Object.keys(opts.hooks || {}).sort(), docLength: text.length,
    });
    editors.push({ view, opts, el });
    return view;
  }

  const globals = {
    marked,
    JsoncParser: require('jsonc-parser'),
    CMEditorView: { lineWrapping: LINE_WRAPPING },
    createCodeEditor,
    cmGetText: view => view.text(),
    cmSetText: (view, text) => { if (view.text() !== text) view.dispatch({ changes: { insert: text } }); },
    cmNormalizeEol: (text, eol = '\n') => String(text).replace(/\r\n?|\n/g, eol),
    cmSetChangeBase: (view, base) => rec('cmSetChangeBase', { base }),
    cmSyntaxCheck: (file, text) => {
      if (!/\.json$/.test(file)) return null;
      try { JSON.parse(text); return { errors: 0, warnings: 0, first: '' }; } catch (error) { return { errors: 1, warnings: 0, first: error.name }; }
    },
    cmOpenSearch: (view, options) => { rec('cmOpenSearch', { replace: !!options?.replace }); return true; },
    cmOpenGotoLine: () => { rec('cmOpenGotoLine'); return true; },
    cmRunEditorKeys: (view, event) => { rec('cmRunEditorKeys', { key: event.key }); return true; },
    cmCreatePreviewFind: () => ({
      open: () => rec('previewFind.open'), close: () => rec('previewFind.close'),
      refresh: () => rec('previewFind.refresh'), findNext: dir => rec('previewFind.next', { dir }),
    }),
    createUnifiedMergeViewer: (host, original, modified, file, options) => {
      const el = host.ownerDocument.createElement('div');
      el.className = 'stub-merge';
      el.setAttribute('data-file', file);
      el.setAttribute('data-read-only', String(!!options?.readOnly));
      el.textContent = `disk: ${original} | mine: ${modified}`;
      host.appendChild(el);
      rec('createUnifiedMergeViewer', { original, modified, file });
      return { destroy: () => { rec('destroyMerge'); el.remove(); } };
    },
  };

  /** Object URLs, a scrollTop that sticks and the measures of headings, before the page's scripts. */
  function prepare(env, { navigatorPlatform = 'Linux x86_64' } = {}) {
    const win = env.window;
    let nextUrl = 0;
    win.URL.createObjectURL = blob => { const url = `blob:demo-${++nextUrl}`; rec('createObjectURL', { url, type: blob.type, size: blob.size }); return url; };
    win.URL.revokeObjectURL = url => rec('revokeObjectURL', { url });
    Object.defineProperty(win.navigator, 'platform', { value: navigatorPlatform, configurable: true });
    // A frame's window: it takes what is posted to it, and the log says what.
    const frames = new WeakMap();
    Object.defineProperty(win.HTMLIFrameElement.prototype, 'contentWindow', {
      configurable: true,
      get() {
        if (!frames.has(this)) {
          frames.set(this, { postMessage: (message, origin, transfer) => rec('postMessage', {
            frame: this.title, type: message.type, bytes: Array.from(new Uint8Array(message.buffer)), origin, transferred: (transfer || []).length,
          }) });
        }
        return frames.get(this);
      },
    });
    const tops = new WeakMap();
    Object.defineProperty(win.Element.prototype, 'scrollTop', {
      configurable: true, get() { return tops.get(this) || 0; }, set(value) { tops.set(this, value); },
    });
    // Headings sit 100px apart, in document order, whatever the layout (jsdom has none).
    win.Element.prototype.getBoundingClientRect = function () {
      const headings = [...this.ownerDocument.querySelectorAll('h1,h2,h3,h4,h5,h6')];
      const at = headings.indexOf(this);
      const anchor = at < 0 && this.closest?.('.markdown-preview') && this.matches('[id], a[name]');
      const top = anchor ? 1000 : at < 0 ? 0 : (at + 1) * 100;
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
  return { ...fake, api, setPlatform: value => { state.platform = value; } };
}

/** What the main process answers to the viewer. */
function viewerResults({ files = {}, drafts = {}, links = {}, ...more } = {}) {
  return {
    readFileForPanel: file => Promise.resolve(files[file] ?? { ok: false, error: `ENOENT: no such file, open '${file}'` }),
    saveFileForPanel: () => Promise.resolve({ ok: true }),
    getDraft: file => drafts[file] ?? null,
    setDraft: () => ({ ok: true }),
    getFileChangeBase: () => Promise.resolve({ ok: true, base: null }),
    getWindowOnTop: () => Promise.resolve(false),
    openFileExternally: () => Promise.resolve({ ok: true }),
    shareFile: () => Promise.resolve({ ok: true }),
    revealFile: () => Promise.resolve({ ok: true }),
    openFileWindow: () => Promise.resolve(true),
    resolveDocumentLink: link => Promise.resolve(links[link] ?? null),
    ...more,
  };
}

const compact = object => Object.fromEntries(Object.entries(object).filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length)));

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
  const errors = w.legacy.errors.map(error => error.message);
  w.legacy.close();
  assert.deepEqual(errors, [], 'the page logged errors');
}

const button = title => `button[title="${title}"]`;

/** The file in its window, the stub editor loaded, ready to be driven. */
async function openWindow(file, { storage = {}, results = {}, platform = 'darwin', navigatorPlatform, ...resultOptions } = {}) {
  const stubs = makeStubs();
  const legacy = await loadFileWindow(file, {
    localStorage: storage,
    api: makeApi({ ...viewerResults(resultOptions), ...results }, platform),
    globals: stubs.globals,
    beforeScripts: env => stubs.prepare(env, { navigatorPlatform }),
  });
  return { legacy, stubs, root: '#file-window' };
}

const text = (content, extra = {}) => ({ ok: true, content, ...extra });
const DEMO = '/home/user/demo-shop';

// ── 1. A code file ──────────────────────────────────────────────────────────

test('file window: a code file, its toolbar and a change on disk', { skip }, async () => {
  const file = `${DEMO}/src/app.js`;
  const w = await openWindow(file, { files: { [file]: text("const total = items.length;\nconsole.log('demo');\n") } });
  const { legacy, stubs } = w;
  const out = { loaded: shot(w, w.root) };

  await legacy.click(button('Toggle line wrapping'));
  out.wrapOn = shot(w, w.root);
  await legacy.click(button('Toggle line wrapping'));
  await legacy.click(button('Smaller text'));
  await legacy.click(button('Smaller text'));
  out.smaller = shot(w, w.root);
  await legacy.click(button('Larger text'));
  await legacy.click(button('Larger text'));
  await legacy.click(button('Larger text'));
  out.larger = shot(w, w.root);

  await legacy.click(button('Copy file path'));
  out.copyPath = shot(w, w.root);
  await legacy.tick(900);
  out.copyPathFlashEnded = shot(w, w.root);
  await legacy.click(button('Copy raw content'));
  out.copyContent = shot(w, w.root);
  await legacy.tick(1300);

  stubs.last().view.type('const total = items.length + 1;\n');
  out.typed = shot(w, w.root);
  await legacy.tick(300);
  out.draftKept = shot(w, w.root);
  await legacy.click(button('Save changes'));
  out.saved = shot(w, w.root);
  await legacy.tick(1300);
  out.afterSave = shot(w, w.root);

  await legacy.click(button('Open in default app'));
  await legacy.click(button('Reveal in Finder'));
  await legacy.click(button('Share'));
  out.openRevealShare = shot(w, w.root);
  legacy.fake.setResult('openFileExternally', Promise.resolve({ ok: false, error: 'No default application' }));
  await legacy.click(button('Open in default app'));
  legacy.fake.setResult('shareFile', Promise.resolve({ ok: false }));
  await legacy.click(button('Share'));
  out.openFailed = shot(w, w.root);

  // The file changed on disk, nothing unsaved: it reloads in place.
  legacy.fake.setResult('readFileForPanel', Promise.resolve(text('const total = items.length + 2; // from disk\n')));
  await legacy.emit('onFileChanged', file);
  out.changedOnDisk = shot(w, w.root);
  // Another file changed: ignored.
  await legacy.emit('onFileChanged', `${DEMO}/src/other.js`);
  out.otherFileChanged = shot(w, w.root);

  check('viewer-file-window-code', out);
  done(w);
});

// ── 2. Markdown ─────────────────────────────────────────────────────────────

const GUIDE = [
  '# Demo Shop', '',
  'Read the [guide](docs/guide.md), the [site](https://example.com/shop), [jump](#usage), the [code](src/app.js#L12),',
  'the [docs folder](docs), a [design file](assets/logo.psd) and a [missing one](nope.md).', '',
  '## Usage', '', 'Run it.', '', '## Usage', '', 'Again. See [the second one](#usage-1), [setup](#setup--teardown), [the end](#the-end) or [nothing](#nothing-here).', '',
  '### Setup & Teardown!', '', '<a name="the-end"></a>The end.', '',
].join('\n');

test('file window: a Markdown file, preview, edit and its links', { skip }, async () => {
  const file = `${DEMO}/README.md`;
  const links = {
    'docs/guide.md': { filePath: `${DEMO}/docs/guide.md`, viewable: true },
    'src/app.js#L12': { filePath: `${DEMO}/src/app.js`, viewable: true, line: 12, column: 1 },
    docs: { filePath: `${DEMO}/docs`, directory: true },
    'assets/logo.psd': { filePath: `${DEMO}/assets/logo.psd`, viewable: false },
  };
  const w = await openWindow(file, { storage: { markdownPreviewMode: 'true' }, files: { [file]: text(GUIDE) }, links });
  const { legacy } = w;
  const scroll = () => legacy.document.querySelector('.markdown-preview')?.scrollTop;
  const out = { loadedAsPreview: shot(w, w.root, { scroll: scroll() }) };

  for (const href of ['docs/guide.md', 'https://example.com/shop', 'src/app.js#L12', 'docs', 'assets/logo.psd', 'nope.md']) {
    await legacy.click(`a[href="${href}"]`);
    out[`link ${href}`] = shot(w, w.root);
  }
  for (const href of ['#usage', '#usage-1', '#setup--teardown', '#the-end', '#nothing-here']) {
    legacy.document.querySelector('.markdown-preview').scrollTop = 0;
    await legacy.click(`a[href="${href}"]`);
    out[`anchor ${href}`] = { scroll: scroll(), ...shot(w, w.root) };
  }

  await legacy.click(button('Back to editor'));
  out.editing = shot(w, w.root);
  await legacy.click(button('Toggle markdown preview'));
  out.previewAgain = shot(w, w.root);
  await legacy.click(button('Back to editor'));
  out.editingAgain = shot(w, w.root);
  done(w);

  // With Source chosen last the file opens for editing, wrapped (with nothing stored it opens formatted: viewer-panel.test.js).
  const edit = await openWindow(file, { storage: { markdownPreviewMode: 'false' }, files: { [file]: text(GUIDE) }, links });
  out.defaultEdit = shot(edit, edit.root);
  await edit.legacy.click(button('Toggle markdown preview'));
  out.defaultEditThenPreview = shot(edit, edit.root);
  done(edit);

  check('viewer-file-window-markdown', out);
});

// ── 3 to 5. Images, PDF, PowerPoint ─────────────────────────────────────────

test('file window: an image, a PDF and a presentation', { skip }, async () => {
  const out = {};
  const image = `${DEMO}/assets/logo.png`;
  const png = { ok: true, content: '', previewType: 'image', mimeType: 'image/png', base64: 'iVBORw0KGgo=' };
  const w = await openWindow(image, { files: { [image]: png } });
  out.image = shot(w, w.root);
  // Changed on disk: the picture is read again, the old URL let go.
  w.legacy.fake.setResult('readFileForPanel', Promise.resolve({ ...png, base64: 'iVBORw0KGgoAAAA=' }));
  await w.legacy.emit('onFileChanged', image);
  out.imageReloaded = shot(w, w.root);
  w.legacy.document.querySelector('.viewer-media-preview img').dispatchEvent(new w.legacy.window.Event('error'));
  out.imageBroken = shot(w, w.root);
  done(w);

  const pdfFile = `${DEMO}/docs/manual.pdf`;
  const pdf = await openWindow(pdfFile, { files: { [pdfFile]: { ok: true, content: '', previewType: 'pdf', mimeType: 'application/pdf', base64: 'JVBERi0xLjQK' } } });
  out.pdf = shot(pdf, pdf.root);
  done(pdf);

  const deck = `${DEMO}/docs/pitch.pptx`;
  const pptx = await openWindow(deck, { files: { [deck]: { ok: true, content: '', previewType: 'pptx', previewUrl: 'axiboard-preview://abcd1234/pitch.pptx', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', base64: 'UEsDBAo=' } } });
  out.pptx = shot(pptx, pptx.root);
  // The frame loaded: the deck's bytes go into it, to its opaque origin.
  const frame = pptx.legacy.document.querySelector('iframe.viewer-preview-frame');
  frame.dispatchEvent(new pptx.legacy.window.Event('load'));
  out.pptxFrameLoaded = shot(pptx, pptx.root);
  done(pptx);

  check('viewer-file-window-media', out);
});

// ── 5b. An HTML file: its sandboxed preview frame ───────────────────────────

test('file window: an HTML file in a sandboxed preview frame, redrawn on a change and edited', { skip }, async () => {
  const file = `${DEMO}/site/index.html`;
  const page = '<!DOCTYPE html><html><head><title>Demo</title></head><body><h1>Demo shop</h1></body></html>\n';
  const preview = { previewUrl: 'axiboard-preview://abcd1234/index.html' };
  const w = await openWindow(file, { files: { [file]: text(page, preview) } });
  const out = { opened: shot(w, w.root) };
  // Changed on disk: the frame is made again from the new text.
  w.legacy.fake.setResult('readFileForPanel', Promise.resolve(text(page.replace('Demo shop', 'Demo shop 2'), preview)));
  await w.legacy.emit('onFileChanged', file);
  out.changedOnDisk = shot(w, w.root);
  await w.legacy.click(button('Back to editor'));
  out.editing = shot(w, w.root);
  await w.legacy.click(button('Preview HTML'));
  out.previewAgain = shot(w, w.root);
  done(w);

  // No asset scope in the address: no base element.
  const bare = `${DEMO}/site/plain.html`;
  const plain = await openWindow(bare, { files: { [bare]: text('<p>plain</p>\n') } });
  out.noAssetScope = shot(plain, plain.root);
  done(plain);

  check('viewer-file-window-html', out);
});

// ── 6. JSON ─────────────────────────────────────────────────────────────────

const PACKAGE_JSON = JSON.stringify({
  name: 'demo-shop', version: '1.2.3', private: true, big: 12345678901234567890, ratio: 1.50,
  scripts: { build: 'vite build', test: 'vitest run' }, tags: ['shop', 'demo', null, true], empty: {}, none: [],
  nested: { deeper: { deepest: { value: 'x' } } },
}, null, 2) + '\n';

test('file window: JSON as a tree, a broken file and back to editing', { skip }, async () => {
  const file = `${DEMO}/package.json`;
  const out = {};
  const w = await openWindow(file, { files: { [file]: text(PACKAGE_JSON) } });
  const { legacy } = w;
  out.tree = shot(w, w.root);
  // A node is opened and closed by its summary; the children of one never opened are built when it is.
  const root = '.json-reader > .json-reader-node > summary';
  await legacy.click(root);
  out.rootCollapsed = shot(w, w.root);
  await legacy.click(root);
  out.rootOpenedAgain = shot(w, w.root);
  await legacy.click(legacy.document.querySelector('.json-reader details:not([open]) > summary'));
  out.nestedOpened = shot(w, w.root);
  await legacy.click(button('Back to editor'));
  out.editing = shot(w, w.root);
  await legacy.click(button('Read JSON as a tree'));
  out.treeAgainKeepsOpen = shot(w, w.root);
  done(w);

  // A file that is not JSON: where it breaks, and the way to the editor.
  const broken = `${DEMO}/broken.json`;
  const b = await openWindow(broken, { files: { [broken]: text('{\n  "a": 1,,\n  "b": 2\n}\n') } });
  out.brokenOnOpen = shot(b, b.root);
  await b.legacy.click('.json-reader-jump');
  out.brokenShownInEditor = shot(b, b.root);
  done(b);

  // Comments are fine in .jsonc, and the editing choice is remembered per viewer.
  const jsonc = `${DEMO}/settings.jsonc`;
  const c = await openWindow(jsonc, { storage: { 'markdownPreviewMode:json': 'false' }, files: { [jsonc]: text('{\n  // comment\n  "a": [1, 2,],\n}\n') } });
  out.jsoncRememberedEditing = shot(c, c.root);
  await c.legacy.click(button('Read JSON as a tree'));
  out.jsoncTree = shot(c, c.root);
  done(c);

  check('viewer-file-window-json', out);
});

// ── 7 to 9. Unsupported, unreadable and missing files ───────────────────────

test('file window: a file with no preview, a read error and a file that is gone', { skip }, async () => {
  const out = {};
  const binary = `${DEMO}/assets/logo.psd`;
  const unsupported = { ok: false, code: 'PREVIEW_UNAVAILABLE', error: 'No preview for this type' };
  const a = await openWindow(binary, { files: { [binary]: unsupported } });
  out.unsupportedOpensExternally = shot(a, a.root);
  done(a);

  const b = await openWindow(binary, {
    files: { [binary]: unsupported }, results: { openFileExternally: () => Promise.resolve({ ok: false, error: 'No default application' }) },
  });
  out.unsupportedCannotOpen = shot(b, b.root);
  done(b);

  const c = await openWindow(binary, { files: { [binary]: unsupported }, results: { openFileExternally: () => Promise.reject(new Error('launcher crashed')) } });
  out.unsupportedLauncherThrows = shot(c, c.root);
  done(c);

  const gone = `${DEMO}/gone.txt`;
  const d = await openWindow(gone, {});
  out.readError = shot(d, d.root);
  done(d);

  const e = await openWindow(gone, { results: { readFileForPanel: () => Promise.reject(new Error('Disk unplugged')) } });
  out.readRejected = shot(e, e.root);
  done(e);

  const f = await openWindow(gone, { files: { [gone]: { ok: false } } });
  out.readFailedWithoutMessage = shot(f, f.root);
  done(f);

  const g = await openWindow('', {});
  out.noFileGiven = shot(g, g.root);
  done(g);

  check('viewer-file-window-errors', out);
});

test('file window: a missing file with unsaved text kept in its draft', { skip }, async () => {
  const file = `${DEMO}/notes/todo.txt`;
  const drafts = { [file]: { base: 'buy milk\n', content: 'buy milk\nbuy bread\n' } };
  const w = await openWindow(file, { drafts });
  const { legacy } = w;
  const out = { loaded: shot(w, w.root) };
  // Save writes the file again: create, the notice goes.
  await legacy.click(button('Save changes'));
  out.saved = shot(w, w.root);
  await legacy.tick(1300);
  out.afterSave = shot(w, w.root);
  done(w);

  // A draft equal to the base of a missing file is still unsaved: the file is not there.
  const same = await openWindow(file, { drafts: { [file]: { base: 'same\n', content: 'same\n' } } });
  out.sameAsBase = shot(same, same.root);
  done(same);

  check('viewer-file-window-draft', out);
});

// ── 10. Changed on disk with unsaved edits: Reload, Keep Mine, Compare ──────

test('file window: a change on disk while there are unsaved edits', { skip }, async () => {
  const file = `${DEMO}/src/cart.js`;
  const w = await openWindow(file, { files: { [file]: text('let cart = [];\n') } });
  const { legacy, stubs } = w;
  const out = {};
  stubs.last().view.type('let cart = [1];\n');
  await legacy.tick(300);
  out.edited = shot(w, w.root);

  legacy.fake.setResult('readFileForPanel', Promise.resolve(text('let cart = [2]; // from disk\n')));
  await legacy.emit('onFileChanged', file);
  out.conflict = shot(w, w.root);

  await legacy.click('[data-act="compare"]');
  out.compare = shot(w, w.root);
  await legacy.click('[data-act="compare"]');
  out.backToEditor = shot(w, w.root);

  await legacy.click('[data-act="keep"]');
  out.keepMine = shot(w, w.root);
  await legacy.tick(300);

  // Again, this time taking the disk's text.
  stubs.last().view.type('let cart = [3];\n');
  await legacy.tick(300);
  legacy.fake.setResult('readFileForPanel', Promise.resolve(text('let cart = [4]; // newer\n')));
  await legacy.emit('onFileChanged', file);
  out.conflictAgain = shot(w, w.root);
  await legacy.click('[data-act="reload"]');
  out.reloaded = shot(w, w.root);

  // The disk changes to exactly what is typed: no question.
  stubs.last().view.type('same on both\n');
  legacy.fake.setResult('readFileForPanel', Promise.resolve(text('same on both\n')));
  await legacy.emit('onFileChanged', file);
  out.sameOnBoth = shot(w, w.root);

  // The window closes with unsaved text: it goes into the draft.
  stubs.last().view.type('last words\n');
  legacy.window.dispatchEvent(new legacy.window.Event('beforeunload', { cancelable: true }));
  out.beforeUnload = shot(w, w.root);

  check('viewer-file-window-conflict', out);
  done(w);
});

// ── 11. Editor tabs ─────────────────────────────────────────────────────────

const SHOP = '/home/user/demo-shop';
const LIBS = '/home/user/demo-libs';
const TAB_FILES = {
  [`${SHOP}/src/app.js`]: text('export const app = 1;\n'),
  [`${SHOP}/lib/app.js`]: text('export const lib = 2;\n'),
  [`${LIBS}/app.js`]: text('export const libs = 3;\n'),
  [`${SHOP}/README.md`]: text('# Demo\n\nHello [guide](docs/guide.md)\n'),
  [`${SHOP}/config.json`]: text('{"ok": true}\n'),
};

/** A host the way the app's Files tab uses the tabs: reads a file when its tab is first shown. */
async function openTabs({ storage = {}, drafts = {}, storageKey = 'editorTabs:demo' } = {}) {
  const stubs = makeStubs();
  const menus = [];
  const confirms = [];
  const answers = { confirmUnsavedChanges: 'discard', confirm: true };
  const legacy = await loadIndex({
    localStorage: storage,
    api: makeApi(viewerResults({ files: TAB_FILES, drafts, confirmUnsavedChanges: () => Promise.resolve(answers.confirmUnsavedChanges) }), 'linux'),
    globals: {
      ...stubs.globals,
      cachedProjectTreeAll: { projects: [
        { id: 'p1', name: 'Demo Shop', root: SHOP, folders: [] },
        { id: 'p2', name: 'Demo Libs', root: LIBS, folders: [] },
      ] },
      fileIconHtml: name => `<i class="file-icon" data-name="${name}"></i>`,
      showContextMenu: (items, position) => { menus.push({ items, position }); },
      gitChangesConfirm: async options => { confirms.push(options); return answers.confirm; },
    },
    beforeScripts: env => stubs.prepare(env),
  });
  const win = legacy.window;
  const host = legacy.document.createElement('div');
  host.id = 'tabs-host';
  legacy.document.body.appendChild(host);
  const events = [];
  const make = () => {
    const tabs = new win.EditorTabs(host, {
      storageKey,
      createPanel: (element, tab, shared) => new win.ViewerPanel(element, {
        ...shared, copyPath: true, copyContent: true, language: 'auto', storageKey: 'markdownPreviewMode',
        onSave: (file, content, options) => win.api.saveFileForPanel(file, content, options),
        onClose: () => tabs.close(tab),
      }),
      onSelect: async tab => {
        if (!tab.loaded) {
          const result = await win.api.readFileForPanel(tab.path);
          if (!result.ok) return;
          tabs.fill(tab, result.content, result);
        }
        tabs.activate(tab);
      },
      projectName: tab => win.editorProjectRoot(tab.path)?.name || '',
      onActivate: tab => events.push({ activate: tab ? tab.path : null }),
      onRemove: tab => events.push({ remove: tab.path }),
      onEmpty: () => events.push({ empty: true }),
    });
    return tabs;
  };
  const w = { legacy, stubs, root: '#tabs-host', make, menus, confirms, answers, events, tabs: null };
  w.tabs = make();
  return w;
}

const menuView = menu => menu && ({
  position: menu.position,
  items: menu.items.map(item => (item.sep ? '---' : item.head ? { head: item.head } : compact({ label: item.label, disabled: item.disabled || undefined, danger: item.danger || undefined, icon: item.icon ? true : undefined }))),
});
const tabsView = w => w.tabs.tabs.map(tab => ({ path: tab.path, pinned: tab.pinned, loaded: tab.loaded, kept: tab.kept, used: tab.used, dirty: w.tabs.isDirty(tab) }));
const tabShot = (w, more = {}) => shot(w, w.root, { tabs: tabsView(w), events: w.events.splice(0), confirms: w.confirms.splice(0), active: w.tabs.active?.path ?? null, ...more });
const tabSelector = file => `.editor-tab[title^="${file}"]`;

test('editor tabs: open, edit, close, pin, menus, mirror and restore', { skip }, async () => {
  const w = await openTabs();
  const { legacy, stubs } = w;
  let tabs = w.tabs;
  const out = { empty: tabShot(w) };
  const open = async file => { const tab = tabs.add(file); await tabs.select(tab); return tab; };

  const files = [`${SHOP}/src/app.js`, `${SHOP}/lib/app.js`, `${LIBS}/app.js`, `${SHOP}/README.md`];
  for (const file of files) await open(file);
  out.fourOpen = tabShot(w);

  // Clicking a tab shows it.
  await legacy.click(tabSelector(files[0]));
  out.clickedFirst = tabShot(w);

  // Typing marks the tab; a close asks.
  const editorOf = file => stubs.editors.filter(e => e.opts.filename === file).pop().view;
  editorOf(files[1]).type('export const lib = 22;\n');
  out.dirtyLib = tabShot(w);
  w.answers.confirmUnsavedChanges = 'cancel';
  const closedCancelled = await tabs.close(tabs.find(files[1]));
  out.closeCancelled = tabShot(w, { closedCancelled });
  w.answers.confirmUnsavedChanges = 'save';
  const closedSaved = await tabs.close(tabs.find(files[1]));
  out.closeSaved = tabShot(w, { closedSaved });
  await legacy.tick(600);

  // The close button and the middle button of a tab.
  await legacy.click(`${tabSelector(files[3])} .editor-tab-close`);
  out.closedByButton = tabShot(w);
  await open(`${SHOP}/config.json`);
  await legacy.dispatch(tabSelector(`${SHOP}/config.json`), 'auxclick', { button: 1 }, 'MouseEvent');
  out.closedByMiddleButton = tabShot(w);

  // Pin, the menu and the close actions of the menu.
  await open(files[3]);
  await open(`${SHOP}/config.json`);
  tabs.setPinned(tabs.find(files[3]), true);
  out.pinned = tabShot(w);
  await legacy.dispatch(tabSelector(`${SHOP}/config.json`), 'contextmenu', { clientX: 40, clientY: 12 }, 'MouseEvent');
  const menu = w.menus.pop();
  out.menuOfConfig = tabShot(w, { menu: menuView(menu) });
  const item = label => menu.items.find(i => i.label === label);
  await item('Copy Path').onClick();
  await item('Copy Relative Path').onClick();
  await item('Open in New Window').onClick();
  await item('Close Others').onClick();
  out.afterMenuActions = tabShot(w);
  await legacy.dispatch(tabSelector(files[3]), 'keydown', { key: 'F10', shiftKey: true }, 'KeyboardEvent');
  out.menuOfPinnedByKeyboard = tabShot(w, { menu: menuView(w.menus.pop()) });
  out.openInWindowFailed = await (async () => { legacy.fake.setResult('openFileWindow', Promise.resolve(false)); await tabs.openInWindow(tabs.find(files[3])); legacy.fake.setResult('openFileWindow', Promise.resolve(true)); return tabShot(w); })();

  // Several files again, then Close Others / Right / Saved / All.
  for (const file of [files[0], files[1], files[2]]) await open(file);
  editorOf(files[2]).type('export const libs = 33;\n');
  const closeWith = async (target, label) => {
    const items = tabs.menuItems(tabs.find(target));
    await items.find(i => i.label === label).onClick();
    return tabShot(w, { closed: label });
  };
  out.closeToTheRight = await closeWith(files[0], 'Close to the Right');
  w.answers.confirmUnsavedChanges = 'discard';
  out.closeSaved2 = await closeWith(files[3], 'Close Saved');
  out.closeAllConfirmed = await closeWith(files[3], 'Close All…');

  // The files remembered, the draft of one, and the tabs back after a restart.
  tabs.destroy();
  w.legacy.localStorage.setItem('editorTabs:demo', JSON.stringify({ files: [
    { path: files[0], data: {}, used: 2 }, { path: files[2], data: { root: LIBS }, used: 5, pinned: true }, { path: files[3], data: {}, used: 3 },
  ] }));
  legacy.fake.setResult('getDraft', file => (file === files[3] ? { base: '# Demo\n', content: '# Demo edited\n' } : null));
  w.tabs = w.make();
  tabs = w.tabs;
  out.restored = tabShot(w);
  out.restoredLastUsed = { lastUsed: w.tabs.lastUsed()?.path };
  await w.tabs.select(w.tabs.find(files[3]));
  out.restoredDraftOpened = tabShot(w);

  // Mirror: another editor's open files, in its order, its shown one last used.
  w.tabs.mirror([{ path: files[0], data: {}, used: 9 }, { path: `${SHOP}/config.json`, data: {}, used: 1, pinned: true }]);
  out.mirrored = tabShot(w);

  // Rename: the tab follows its file.
  await w.tabs.relocate(w.tabs.find(files[3]), `${SHOP}/docs/README.md`);
  out.relocated = tabShot(w);

  // A syntax check shows on a tab.
  await open(`${SHOP}/config.json`);
  editorOf(`${SHOP}/config.json`).type('{"ok": ,}\n');
  out.syntaxInvalid = tabShot(w);

  check('viewer-editor-tabs', out);
  done(w);
});

test('editor tabs: labels, helpers and the tabs a close action takes', { skip }, async () => {
  const w = await openTabs();
  const out = await w.legacy.run(win => ({
    labelsOneProject: win.editorTabLabels([
      { filePath: '/r/a/src/index.js' }, { filePath: '/r/a/test/index.js' }, { filePath: '/r/a/readme.md' }, { filePath: '/r/b/src/index.js' },
    ]),
    labelsTwoProjects: win.editorTabLabels([
      { filePath: '/r/a/index.js', project: 'Alpha' }, { filePath: '/r/b/index.js', project: 'Beta' }, { filePath: '/r/a/only.js', project: 'Alpha' },
      { filePath: '/r/c/x/index.js', project: 'Beta' }, { filePath: 'C:\\win\\dir\\file.txt', project: '' },
    ]),
    relativePath: [
      win.editorRelativePath('/r/a', '/r/a/src/x.js'), win.editorRelativePath('/r/a/', '/r/a/x.js'), win.editorRelativePath('/r/a', '/r/ab/x.js'),
      win.editorRelativePath('', '/x'), win.editorRelativePath('C:\\p', 'C:\\p\\sub\\f.txt'), win.editorRelativePath('/r/a', '/r/a'),
    ],
    projectRoot: [win.editorProjectRoot(`${SHOP}/src/x.js`), win.editorProjectRoot(`${LIBS}/y.js`), win.editorProjectRoot('/elsewhere/z.js')],
    toClose: (() => {
      const bar = [{ id: 1, pinned: true }, { id: 2 }, { id: 3, dirty: true }, { id: 4 }, { id: 5, pinned: true }];
      const dirty = tab => !!tab.dirty;
      const ids = tabs => tabs.map(t => t.id);
      return Object.fromEntries(['close', 'others', 'right', 'saved', 'all', 'nothing'].map(action => [action, ids(win.editorTabsToClose(bar, action, bar[2], dirty))]));
    })(),
    afterPin: (() => {
      const bar = [{ id: 1, pinned: true }, { id: 2 }, { id: 3 }, { id: 4 }];
      const pinned = win.editorTabsAfterPin(bar, bar[3], true).map(t => [t.id, !!t.pinned]);
      const unpinned = win.editorTabsAfterPin(bar.slice(), bar[0], false).map(t => [t.id, !!t.pinned]);
      return { pinned, unpinned };
    })(),
    stored: [win.storedEditorTabs('nothing'), (win.localStorage.setItem('k', 'not json'), win.storedEditorTabs('k')),
      (win.localStorage.setItem('k', JSON.stringify({ files: [{ path: '/a' }, { path: 5 }, {}] })), win.storedEditorTabs('k'))],
  }));
  check('viewer-editor-tabs-helpers', JSON.parse(JSON.stringify(out)));
  done(w);
});

// ── 12. File actions ────────────────────────────────────────────────────────

/** What the menu items say, and which of them can be run. */
const itemsView = items => items.map(item => (item.sep ? '---' : item.head ? { head: item.head } : compact({
  label: item.label, icon: item.icon ? true : undefined, disabled: item.disabled || undefined, danger: item.danger || undefined,
})));

test('file actions: the entry menu, its actions, the path helpers and unsupported files', { skip }, async () => {
  const out = {};
  const stubs = makeStubs();
  const shown = [];
  const log = [];
  const legacy = await loadIndex({
    api: makeApi(viewerResults({
      manageProjectEntry: (root, relative, action, name) => Promise.resolve(
        action === 'trash' && relative === 'broken' ? { ok: false, error: 'Permission denied' }
          : { ok: true, cancelled: action === 'trash' && relative === 'cancelled', changes: [{ action, relative, name }] },
      ),
      writeClipboard: () => Promise.resolve(),
    }), 'darwin'),
    globals: {
      PICONS: new Proxy({}, { get: (_target, name) => size => `<i class="picon-${String(name)}-${size}"></i>` }),
      showContextMenu: (items, position) => { shown.push({ items, position }); },
      showPromptDialog: async options => { log.push({ prompt: options }); return 'renamed.js'; },
      applyProjectFileAction: async result => { log.push({ applyProjectFileAction: result }); },
      applyBrowserFileAction: async result => { log.push({ applyBrowserFileAction: result }); },
      canManageBrowserEntry: (root, relative) => relative !== 'locked.js',
      ...stubs.globals,
    },
    beforeScripts: env => stubs.prepare(env),
  });
  const win = legacy.window;
  const root = '/home/user/demo-shop';
  const fileEntry = { name: 'app.js', relativePath: 'src/app.js', type: 'file', viewable: true };
  const folderEntry = { name: 'src', relativePath: 'src', type: 'directory' };
  const binaryEntry = { name: 'logo.psd', relativePath: 'assets/logo.psd', type: 'file', viewable: false };
  const odd = { name: 'link', relativePath: 'link', type: 'symlink' };
  const open = () => log.push({ opened: true });

  const menus = (platform) => {
    legacy.fake.setPlatform(platform);
    return Object.fromEntries([['file', fileEntry], ['folder', folderEntry], ['binary', binaryEntry], ['other', odd]]
      .map(([k, entry]) => [k, itemsView(win.fileEntryMenuItems(root, entry, open))]));
  };
  out.menuDarwin = menus('darwin');
  out.menuWin32 = menus('win32');
  out.menuLinux = menus('linux');
  legacy.fake.setPlatform('linux');

  // Run every action of the file's menu.
  const items = win.fileEntryMenuItems(root, fileEntry, open);
  const run = async label => { await items.find(i => i.label === label).onClick(); };
  out.actions = {};
  for (const label of ['Open in editor / preview', 'Reveal in File Manager', 'Copy path', 'Copy relative path', 'Rename…', 'Move to Trash…']) {
    await run(label);
    out.actions[label] = { calls: legacy.fake.take(), log: log.splice(0).map(x => JSON.parse(JSON.stringify(x))), dialogs: legacy.dialogs.splice(0) };
  }
  const folderItems = win.fileEntryMenuItems(root, folderEntry, open);
  await folderItems.find(i => i.label === 'Open folder').onClick();
  out.actions['Open folder'] = { calls: legacy.fake.take(), log: log.splice(0) };
  // Refusals and failures.
  const locked = win.fileEntryMenuItems(root, { ...fileEntry, relativePath: 'locked.js' }, open);
  await locked.find(i => i.label === 'Rename…').onClick();
  await locked.find(i => i.label?.startsWith('Move to')).onClick();
  const broken = win.fileEntryMenuItems(root, { ...fileEntry, relativePath: 'broken', name: 'broken' }, open);
  await broken.find(i => i.label?.startsWith('Move to')).onClick();
  const cancelled = win.fileEntryMenuItems(root, { ...fileEntry, relativePath: 'cancelled', name: 'cancelled' }, open);
  await cancelled.find(i => i.label?.startsWith('Move to')).onClick();
  out.refusals = { calls: legacy.fake.take(), log: log.splice(0).map(x => JSON.parse(JSON.stringify(x))), dialogs: legacy.dialogs.splice(0) };

  // bindFileEntryMenu: right click and the keyboard.
  const row = legacy.document.createElement('div');
  row.id = 'entry-row';
  legacy.document.body.appendChild(row);
  win.bindFileEntryMenu(row, root, fileEntry, open);
  await legacy.dispatch('#entry-row', 'contextmenu', { clientX: 15, clientY: 25 }, 'MouseEvent');
  await legacy.keydown('#entry-row', 'ContextMenu');
  await legacy.keydown('#entry-row', 'F10', { shiftKey: true });
  await legacy.keydown('#entry-row', 'F10');
  await legacy.keydown('#entry-row', 'a');
  out.bind = shown.splice(0).map(({ items: list, position }) => ({ position: position.anchor ? { anchor: position.anchor.id } : position, items: itemsView(list).length }));

  // openUnsupportedFile.
  const unsupported = async (result, projectRoot) => {
    const returned = await win.openUnsupportedFile(result, '/home/user/demo-shop/a.psd', projectRoot);
    return { returned, calls: legacy.fake.take(), dialogs: legacy.dialogs.splice(0) };
  };
  out.openUnsupported = {
    supported: await unsupported({ ok: true, content: 'x' }),
    nothing: await unsupported(undefined),
    otherError: await unsupported({ ok: false, error: 'boom' }),
    unavailable: await unsupported({ ok: false, code: 'PREVIEW_UNAVAILABLE' }, root),
  };
  legacy.fake.setResult('openFileExternally', Promise.resolve({ ok: false, error: 'No default application' }));
  out.openUnsupported.refused = await unsupported({ code: 'PREVIEW_UNAVAILABLE' });
  legacy.fake.setResult('openFileExternally', Promise.resolve({ ok: false }));
  out.openUnsupported.refusedWithoutText = await unsupported({ code: 'PREVIEW_UNAVAILABLE' });
  legacy.fake.setResult('openFileExternally', () => { throw new Error('launcher crashed'); });
  out.openUnsupported.throws = await unsupported({ code: 'PREVIEW_UNAVAILABLE' });

  // The path helpers.
  const helpers = platform => {
    legacy.fake.setPlatform(platform);
    const change = {
      rename: { projectPath: root, relativePath: 'src/app.js', newRelativePath: 'src/main.js', filePath: `${root}/src/app.js`, newFilePath: `${root}/src/main.js` },
      folder: { projectPath: root, relativePath: 'src', newRelativePath: 'lib', filePath: `${root}/src`, newFilePath: `${root}/lib` },
      trash: { projectPath: root, relativePath: 'src', filePath: `${root}/src` },
      otherRoot: { projectPath: root, relativePath: 'src/app.js', newRelativePath: 'app.js', newProjectPath: '/home/user/demo-libs', filePath: `${root}/src/app.js`, newFilePath: '/home/user/demo-libs/app.js' },
      several: { changes: [
        { projectPath: root, relativePath: 'docs', filePath: `${root}/docs` },
        { projectPath: root, relativePath: 'src', newRelativePath: 'lib', filePath: `${root}/src`, newFilePath: `${root}/lib` },
      ] },
    };
    const inputs = [`${root}/src/app.js`, `${root}/src/app.js/child`, `${root}/src/other.js`, `${root}/srcery.js`, `${root}/docs/a.md`, '', null, `${root.toUpperCase()}/SRC/APP.JS`];
    return {
      entryPath: [win.projectEntryPath('/home/user/demo-shop', 'src/app.js'), win.projectEntryPath('/home/user/demo-shop/', ''), win.projectEntryPath('C:\\p\\', 'a\\b')],
      remap: Object.fromEntries(Object.entries(change).map(([name, c]) => [name, inputs.map(value => win.remapFileActionPath(value, c))])),
      relative: Object.fromEntries(Object.entries(change).map(([name, c]) => [name, ['src/app.js', 'src', 'src/x/y.js', 'docs', 'README.md', ''].map(rel => win.remapFileActionRelative(root, rel, c))])),
    };
  };
  out.pathsPosix = JSON.parse(JSON.stringify(helpers('linux')));
  out.pathsWin32 = JSON.parse(JSON.stringify(helpers('win32')));

  check('viewer-file-actions', JSON.parse(JSON.stringify(out)));
  done({ legacy, stubs });
});

// ── 13. JSON reader ─────────────────────────────────────────────────────────

test('JSON reader: parsing, the tree, toggling and re-rendering', { skip }, async () => {
  const stubs = makeStubs();
  const legacy = await loadIndex({ globals: stubs.globals, beforeScripts: env => stubs.prepare(env) });
  const win = legacy.window;
  const out = {};

  const wide = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`key${String(i).padStart(2, '0')}`, { n: i }]));
  const sample = `{
  "name": "demo-shop",
  "version": "1.2.3",
  "exact": 12345678901234567890,
  "float": 1.50,
  "exp": 1e-7,
  "dup": 1,
  "dup": 2,
  "unicode": "caf\\u00e9 \\"quoted\\" <b>&amp;</b>",
  "truthy": true,
  "nothing": null,
  "empty": {},
  "none": [],
  "list": [1, "two", [3, [4, [5]]], { "six": 6 }],
  "wide": ${JSON.stringify(wide)},
  "a/b c": { "x": 1 }
}`;
  out.parse = {
    ok: JSON.parse(JSON.stringify(win.JsonReader.parseJsonForReader(sample).ok)),
    errors: JSON.parse(JSON.stringify([
      '{"a": 1,,}', '{"a" 1}', '{a: 1}', '[1, 2', '{"a": 1} extra', '', '   ', '{"a": "unterminated', '{"a": 01}', '{"a": "\\x"}', '{"a": 1, // c\n"b": 2}',
      '\ufeff{"a": 1,}', '[' + '['.repeat(600), '{"a":\n\n  tru}',
    ].map(source => win.JsonReader.parseJsonForReader(source)))),
    jsonc: JSON.parse(JSON.stringify([
      win.JsonReader.parseJsonForReader('{"a": 1, // c\n "b": [1,],}', { comments: true }),
      win.JsonReader.parseJsonForReader('\ufeff{"a": 1}'),
    ])),
    lineColumn: [win.JsonReader.lineColumn('a\nbc\nd', 0), win.JsonReader.lineColumn('a\nbc\nd', 3), win.JsonReader.lineColumn('a\nbc\nd', 99)],
  };

  const container = legacy.document.createElement('div');
  container.id = 'reader';
  legacy.document.body.appendChild(container);
  const state = { open: null };
  const parsed = win.JsonReader.parseJsonForReader(sample);
  win.JsonReader.renderTree(container, parsed.root, state);
  const w = { legacy, stubs };
  const view = more => shot(w, '#reader', { open: [...state.open].sort(), ...more });
  out.rendered = view();

  const summaries = () => [...container.querySelectorAll('summary')];
  const summaryOf = label => summaries().find(s => s.textContent.includes(label));
  await legacy.click(summaryOf('"list"'));
  out.listToggled = view();
  await legacy.click(summaryOf('"wide"'));
  out.wideOpened = view();
  await legacy.click(summaryOf('"list"'));
  out.listToggledBack = view();
  await legacy.click(summaryOf('"a/b c"'));
  out.slashKeyOpened = view();

  // Rendered again with the same state: what the user left open stays open.
  container.replaceChildren();
  win.JsonReader.renderTree(container, parsed.root, state);
  out.rerenderedWithState = view();
  container.replaceChildren();
  win.JsonReader.renderTree(container, win.JsonReader.parseJsonForReader('[1, [2, 3], {"k": []}]').root, { open: null });
  out.smallArray = view();
  container.replaceChildren();
  win.JsonReader.renderTree(container, win.JsonReader.parseJsonForReader('"just a string"').root, { open: null });
  out.scalarRoot = view();

  check('viewer-json-reader', out);
  done(w);
});

// ── 14. The toolbar ─────────────────────────────────────────────────────────

test('viewer toolbar: every option on, the setters, the flashes and the Markdown toggle', { skip }, async () => {
  const out = {};
  const ALL = {
    copyPath: true, copyContent: true, preview: true, wrap: true, find: true, gotoLine: true, save: true, openExternal: true,
    share: true, reveal: true, fontSize: true, popOut: true, close: true, diffToggle: true,
  };
  for (const [name, platform, navigatorPlatform] of [['darwin', 'darwin', 'MacIntel'], ['linux', 'linux', 'Linux x86_64'], ['win32', 'win32', 'Win32']]) {
    const stubs = makeStubs();
    const legacy = await loadIndex({
      api: makeApi(viewerResults(), platform), globals: stubs.globals, beforeScripts: env => stubs.prepare(env, { navigatorPlatform }),
    });
    const win = legacy.window;
    const holder = legacy.document.createElement('div');
    holder.id = 'toolbar-host';
    legacy.document.body.appendChild(holder);
    const w = { legacy, stubs };
    const toolbar = win.createViewerToolbar(ALL);
    holder.appendChild(toolbar.el);
    const entry = { all: shot(w, '#toolbar-host') };

    toolbar.setTitle('app.js');
    toolbar.setPath(`${DEMO}/src/app.js`);
    toolbar.setDirty(true);
    toolbar.setPreviewMode(true);
    toolbar.setWrapMode(true);
    entry.setters = shot(w, '#toolbar-host');
    toolbar.setDirty(false);
    toolbar.setPreviewMode(false);
    toolbar.setWrapMode(false);
    toolbar.flashSave();
    toolbar.flashCopyPath();
    toolbar.flashCopyContent();
    entry.flashing = shot(w, '#toolbar-host');
    await legacy.tick(1300);
    entry.flashEnded = shot(w, '#toolbar-host');
    entry.keys = Object.keys(toolbar).sort();

    if (name === 'linux') {
      const bare = win.createViewerToolbar({});
      holder.replaceChildren(bare.el);
      entry.bare = shot(w, '#toolbar-host');
      bare.flashSave();
      bare.flashCopyPath();
      bare.setPreviewMode(true);
      bare.setWrapMode(true);
      entry.bareKeys = Object.keys(bare).filter(k => bare[k] === null).sort();

      // flashButtonText: an icon button flashes colour, a text button its text.
      const iconButton = legacy.document.createElement('button');
      iconButton.className = 'fp-icon-btn';
      iconButton.innerHTML = '<b>icon</b>';
      const textButton = legacy.document.createElement('button');
      textButton.innerHTML = '<i>Save</i>';
      holder.replaceChildren(iconButton, textButton);
      win.flashButtonText(iconButton, 'Done', 500);
      win.flashButtonText(textButton, 'Done', 500);
      entry.flashButtonText = shot(w, '#toolbar-host');
      await legacy.tick(499);
      entry.flashButtonTextAlmostOver = shot(w, '#toolbar-host');
      await legacy.tick(1);
      entry.flashButtonTextOver = shot(w, '#toolbar-host');
      win.flashButtonText(textButton, 'Default duration');
      await legacy.tick(1199);
      entry.flashDefaultAlmost = shot(w, '#toolbar-host');
      await legacy.tick(1);
      entry.flashDefaultOver = shot(w, '#toolbar-host');

      // toggleMarkdownPreview.
      const editorEl = legacy.document.createElement('div');
      const previewEl = legacy.document.createElement('div');
      const toggleBtn = legacy.document.createElement('button');
      editorEl.textContent = 'editor';
      holder.replaceChildren(editorEl, previewEl, toggleBtn);
      const view = { text: () => '# Title\n\n*words* and [a link](x.md)\n', state: { doc: { toString: () => '# Title\n\n*words* and [a link](x.md)\n' } } };
      const toggled = [];
      toggled.push(win.toggleMarkdownPreview({ editorEl, previewEl, toggleBtn, editorView: view, isPreview: false, storageKey: 'demoPreview' }));
      entry.previewOn = shot(w, '#toolbar-host');
      toggled.push(win.toggleMarkdownPreview({ editorEl, previewEl, toggleBtn, editorView: view, isPreview: true, storageKey: 'demoPreview' }));
      entry.previewOff = shot(w, '#toolbar-host');
      toggled.push(win.toggleMarkdownPreview({ editorEl, previewEl, toggleBtn, editorView: null, isPreview: false }));
      entry.previewOnNoEditorNoKey = shot(w, '#toolbar-host');
      entry.toggled = toggled;
    }
    out[name] = entry;
    done(w);
  }
  check('viewer-toolbar', out);
});
