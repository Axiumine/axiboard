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
const { loadLegacy, skip, check, makeStubs, makeApi, viewerResults, shot, done, text, DEMO } = require('./helpers/viewer-golden-rig');

// ── How the code is loaded (the one place to change) ────────────────────────
/** The file window page: all its tags run (codemirror-bundle.js is denied by the harness). */
const FILE_WINDOW = { page: 'file-window', islands: true };

const loadFileWindow = (file, opts) =>
  loadLegacy({
    ...FILE_WINDOW,
    ...opts,
    url: `http://localhost/file-window.html?file=${encodeURIComponent(file)}`,
  });

const button = (title) => `button[title="${title}"]`;

/** The file in its window, the stub editor loaded, ready to be driven. */
async function openWindow(file, { storage = {}, results = {}, platform = 'darwin', navigatorPlatform, ...resultOptions } = {}) {
  const stubs = makeStubs();
  const legacy = await loadFileWindow(file, {
    localStorage: storage,
    api: makeApi({ ...viewerResults(resultOptions), ...results }, platform),
    globals: stubs.globals,
    beforeScripts: (env) => stubs.prepare(env, { navigatorPlatform }),
  });
  return { legacy, stubs, root: '#file-window' };
}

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
  '# Demo Shop',
  '',
  'Read the [guide](docs/guide.md), the [site](https://example.com/shop), [jump](#usage), the [code](src/app.js#L12),',
  'the [docs folder](docs), a [design file](assets/logo.psd) and a [missing one](nope.md).',
  '',
  '## Usage',
  '',
  'Run it.',
  '',
  '## Usage',
  '',
  'Again. See [the second one](#usage-1), [setup](#setup--teardown), [the end](#the-end) or [nothing](#nothing-here).',
  '',
  '### Setup & Teardown!',
  '',
  '<a name="the-end"></a>The end.',
  '',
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

const PACKAGE_JSON =
  JSON.stringify(
    {
      name: 'demo-shop',
      version: '1.2.3',
      private: true,
      // More digits than a number holds, as a file may have.
      big: Number('12345678901234567890'),
      ratio: 1.5,
      scripts: { build: 'vite build', test: 'vitest run' },
      tags: ['shop', 'demo', null, true],
      empty: {},
      none: [],
      nested: { deeper: { deepest: { value: 'x' } } },
    },
    null,
    2,
  ) + '\n';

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
    files: { [binary]: unsupported },
    results: { openFileExternally: () => Promise.resolve({ ok: false, error: 'No default application' }) },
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
