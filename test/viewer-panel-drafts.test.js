// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The viewer panel: changes on disk, unsaved drafts, links and Markdown.
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./helpers/viewer-panel-rig');

test('a change on disk is put in place when nothing is unsaved, and asked about when something is', async () => {
  const { panel, api, context, toolbar } = setup();
  const set = [];
  context.window.cmSetText = (view, text) => {
    set.push(text);
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
    return true;
  };
  let disk = 'a';
  api.readFileForPanel = async () => ({ ok: true, content: disk });
  panel.open('Code', '/app.js', 'a');
  disk = 'from disk';
  await panel._reloadFromDisk();
  assert.deepEqual(set, ['from disk'], 'reloaded in place (keeping the cursor)');
  assert.equal(panel.getContent(), 'from disk');
  assert.equal(panel.isDirty(), false);
  // Unsaved changes: never overwritten, a question instead.
  panel.editorView.dispatch({ changes: { from: 0, to: 9, insert: 'mine' } });
  disk = 'from disk again';
  await panel._reloadFromDisk();
  assert.equal(panel.getContent(), 'mine');
  assert.equal(panel.conflictEl.hidden, false);
  assert.equal(toolbar.el.nextElementSibling, panel.conflictEl, 'the question sits under the toolbar');
  // Reload takes the disk; the question goes.
  panel._applyDiskContent(panel._diskContent);
  assert.equal(panel.getContent(), 'from disk again');
  assert.equal(panel.conflictEl.hidden, true);
  assert.equal(panel.isDirty(), false);
  // The disk saying what the editor has (its own save) is no question.
  panel.editorView.dispatch({ changes: { from: 0, to: 15, insert: 'saved' } });
  disk = 'saved';
  await panel._reloadFromDisk();
  assert.equal(panel.conflictEl.hidden, true);
  assert.equal(panel.isDirty(), false);
});

test("the text given back and compared keeps the file's line breaks (cmGetText)", () => {
  const { panel, context } = setup();
  // As the editor does: its lines split on any break, given back with the file's CRLF.
  context.window.cmGetText = (view) => view.state.doc.toString().replace(/\r?\n/g, '\r\n');
  panel.open('Win', '/win.txt', 'a\r\nb');
  assert.equal(panel.getContent(), 'a\r\nb');
  assert.equal(panel.isDirty(), false);
});

test('Cmd/Ctrl+F where no field has the focus opens the find bar of the viewer shown', () => {
  const { panel, context, window, document } = setup();
  const opened = [];
  context.window.cmOpenSearch = (view, opts) => {
    opened.push(opts);
    return true;
  };
  panel.open('Code', '/app.js', 'a');
  // Shown: in the page, and with a box (jsdom has no layout).
  document.body.append(panel.container);
  Object.defineProperty(panel.container, 'getClientRects', { value: () => [{}], configurable: true });
  const field = document.body.appendChild(document.createElement('input'));
  const key = ({ target = document.body, ...props }) => {
    const event = new window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...props });
    target.dispatchEvent(event);
    return event;
  };
  assert.equal(key({ key: 'f', code: 'KeyF', metaKey: true }).defaultPrevented, true);
  // (Objects made in the vm's realm: compared as JSON.)
  assert.deepEqual(JSON.parse(JSON.stringify(opened)), [{ replace: false }]);
  assert.equal(key({ key: 'ƒ', code: 'KeyF', metaKey: true, altKey: true }).defaultPrevented, true);
  assert.deepEqual(JSON.parse(JSON.stringify(opened.at(-1))), { replace: true });
  // A field keeps its keys; other keys pass.
  assert.equal(key({ key: 'f', code: 'KeyF', metaKey: true, target: field }).defaultPrevented, false);
  assert.equal(key({ key: 'k', code: 'KeyK', metaKey: true }).defaultPrevented, false);
  assert.equal(opened.length, 2);
});

test("the editor's keys work from the toolbar: F3, Ctrl+G, Cmd+Shift+O go to the editor", () => {
  const { panel, context } = setup();
  const ran = [];
  context.window.cmRunEditorKeys = (view, event) => {
    ran.push(event.key);
    return true;
  };
  panel.open('Code', '/app.js', 'a');
  Object.defineProperty(panel.editorView, 'dom', { value: { contains: () => false }, configurable: true, writable: true });
  for (const props of [
    { key: 'F3', code: 'F3' },
    { key: 'g', code: 'KeyG', ctrlKey: true },
    { key: 'O', code: 'KeyO', metaKey: true, shiftKey: true },
    { key: 'x', code: 'KeyX' },
  ]) {
    const event = { metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, target: { tagName: 'BUTTON', closest: () => null }, defaultPrevented: false, ...props };
    event.preventDefault = () => {
      event.defaultPrevented = true;
    };
    panel._onKeyDown(event);
  }
  assert.deepEqual(ran, ['F3', 'g', 'O']);
});

/** The drafts of main (file-drafts.js) as preload.js gives them to a window. */
function draftApi(drafts = new Map()) {
  return {
    drafts,
    getDraft: (filePath) => drafts.get(filePath) || null,
    setDraft: (filePath, draft) => {
      drafts.set(filePath, { ...draft });
      return { ok: true };
    },
    removeDraft: (filePath) => drafts.delete(filePath),
  };
}

/** A viewer with drafts, and a way to type in it. */
function draftSetup(drafts, options) {
  const made = setup(options);
  const { drafts: kept, ...methods } = draftApi(drafts);
  Object.assign(made.api, methods);
  const type = (text, panel = made.panel) => panel.editorView.dispatch({ changes: { from: 0, to: panel.editorView.state.doc.length, insert: text } });
  return { ...made, drafts: kept, type };
}

test('what is typed goes into the draft after a pause, and comes back after a restart', async () => {
  const first = draftSetup();
  first.panel.open('Code', '/app.js', 'saved');
  first.type('typed');
  assert.equal(first.drafts.size, 0, 'not on every key');
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.deepEqual(first.drafts.get('/app.js'), { content: 'typed', base: 'saved' });

  const second = draftSetup(first.drafts);
  second.panel.open('Code', '/app.js', 'saved');
  assert.equal(second.panel.getContent(), 'typed');
  assert.equal(second.panel.isDirty(), true);
  assert.equal(second.toolbar.dirty, true);
});

test('showing another file, or closing the viewer or the window, keeps what is typed', () => {
  const { panel, drafts, type, context } = draftSetup();
  panel.open('A', '/a.js', 'a');
  type('a typed');
  panel.open('B', '/b.js', 'b');
  assert.equal(drafts.get('/a.js').content, 'a typed');
  panel.open('A', '/a.js', 'a');
  assert.equal(panel.getContent(), 'a typed');
  type('a typed more');
  panel.destroy();
  assert.equal(drafts.get('/a.js').content, 'a typed more');

  panel.open('B', '/b.js', 'b');
  type('b typed');
  const unload = new context.window.Event('beforeunload', { cancelable: true });
  context.window.dispatchEvent(unload);
  const held = unload.defaultPrevented;
  assert.equal(drafts.get('/b.js').content, 'b typed');
  assert.equal(held, false);
});

test('a draft that cannot be written holds the window and says why', () => {
  const { panel, api, type, context } = draftSetup();
  api.setDraft = () => ({ ok: false, error: 'disk full' });
  panel.open('A', '/a.js', 'a');
  type('a typed');
  const unload = new context.window.Event('beforeunload', { cancelable: true });
  context.window.dispatchEvent(unload);
  const held = unload.defaultPrevented;
  assert.equal(held, true);
  assert.match(panel.noticeEl.textContent, /disk full/);
});

test("saving, undoing back to the file, and Don't Save drop the draft", async () => {
  const { panel, api, drafts, type, writes } = draftSetup();
  panel.open('A', '/a.js', 'a');
  type('one');
  panel._flushDraft();
  await panel._save();
  assert.deepEqual(writes, [['/a.js', 'one']]);
  assert.equal(drafts.size, 0);

  type('two');
  panel._flushDraft();
  type('one');
  panel._flushDraft();
  assert.equal(drafts.size, 0);

  type('three');
  panel._flushDraft();
  api.confirmUnsavedChanges = async () => 'discard';
  assert.equal(await panel.confirmLeave(), true);
  assert.equal(drafts.size, 0);
  panel.destroy();
  assert.equal(drafts.size, 0, 'not written again on the way out');
});

test('text typed while a save is under way stays unsaved and kept', async () => {
  let done;
  const { panel, drafts, type } = draftSetup(undefined, {
    onSave: () =>
      new Promise((resolve) => {
        done = resolve;
      }),
  });
  panel.open('A', '/a.js', 'a');
  type('one');
  const saving = panel._save();
  type('one two');
  done({ ok: true });
  await saving;
  assert.equal(panel.isDirty(), true);
  assert.deepEqual(drafts.get('/a.js'), { content: 'one two', base: 'one' });
});

test('a draft of a file that changed since is shown with the question', () => {
  const { panel } = draftSetup(new Map([['/a.js', { content: 'mine', base: 'old' }]]));
  panel.open('A', '/a.js', 'new on disk');
  assert.equal(panel.getContent(), 'mine');
  assert.equal(panel.conflictEl.hidden, false);
  panel._keepMine();
  assert.equal(panel.conflictEl.hidden, true);
});

test('a file that is gone shows its draft, and Save writes it again', async () => {
  const calls = [];
  const { panel, drafts } = draftSetup(new Map([['/gone.js', { content: 'kept', base: 'was' }]]), {
    onSave: async (...args) => {
      calls.push(args);
      return { ok: true };
    },
  });
  panel.open('Gone', '/gone.js', 'was', { missing: true });
  assert.equal(panel.getContent(), 'kept');
  assert.equal(panel.isDirty(), true);
  assert.match(panel.noticeEl.textContent, /no longer on disk/);
  await panel._save();
  assert.equal(JSON.stringify(calls), JSON.stringify([['/gone.js', 'kept', { create: true }]]));
  assert.equal(drafts.size, 0);
  assert.equal(panel.isDirty(), false);
  assert.equal(panel.noticeEl.hidden, true);
});

test('two viewers of one file show the same unsaved text', async () => {
  const { panel, drafts, type, context } = draftSetup();
  const other = new context.window.ViewerPanel(context.document.createElement('div'), { language: 'auto', onSave: async () => ({ ok: true }) });
  context.window.cmSetText = (view, text) => {
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
    return true;
  };
  // The harness gives every viewer the same toolbar.
  panel.open('A', '/a.js', 'a');
  other.open('A', '/a.js', 'a');
  type('typed here');
  panel._flushDraft();
  assert.equal(other.getContent(), 'typed here');
  assert.equal(other.isDirty(), true);
  await other._save();
  assert.equal(panel.isDirty(), false);
  assert.equal(drafts.size, 0);
});

test('a renamed file keeps its unsaved text as unsaved', async () => {
  const { panel, api, drafts, type } = draftSetup();
  api.readFileForPanel = async () => ({ ok: true, content: 'a' });
  panel.open('A', '/a.js', 'a');
  type('typed');
  panel._flushDraft();
  // As main moves the draft along with the file.
  drafts.set('/b.js', drafts.get('/a.js'));
  drafts.delete('/a.js');
  await panel.relocate('B', '/b.js');
  assert.equal(panel.isDirty(), true);
  assert.deepEqual(drafts.get('/b.js'), { content: 'typed', base: 'a' });
});

test('a file moved to the Trash takes its draft with it', () => {
  const { panel, drafts, type } = draftSetup();
  panel.open('A', '/a.js', 'a');
  type('typed');
  panel._flushDraft();
  panel.dispose({ discard: true });
  assert.equal(drafts.size, 0);
});

// A Markdown file shown, and a click on one of its preview's links.
function linkSetup(options, targets = {}) {
  const made = setup(options);
  const calls = [];
  Object.assign(made.api, {
    resolveDocumentLink: async (reference, from) => {
      calls.push(['resolve', reference, from]);
      return targets[reference] || null;
    },
    openExternal: async (url) => calls.push(['external', url]),
    openPath: async (folder) => calls.push(['folder', folder]),
    revealFile: (file) => calls.push(['reveal', file]),
    readFileForPanel: async (filePath) => ({ ok: true, filePath, previewType: 'text', content: '# Linked' }),
  });
  made.panel.open('Manual', '/docs/manual.md', '# Manual');
  const click = async (href) => {
    let prevented = false;
    const link = { getAttribute: () => href };
    made.panel._onPreviewClick({
      target: { closest: () => link },
      preventDefault: () => {
        prevented = true;
      },
    });
    await new Promise((resolve) => setImmediate(resolve));
    return prevented;
  };
  return { ...made, calls, click };
}

test("a link to a file opens it in the viewer, from the shown file's folder, without moving the window", async () => {
  const { panel, calls, click } = linkSetup({}, { 'script.md': { filePath: '/docs/script.md', viewable: true } });
  assert.equal(await click('script.md'), true);
  assert.deepEqual(calls, [['resolve', 'script.md', '/docs/manual.md']]);
  assert.equal(panel.filePath, '/docs/script.md');
  assert.equal(panel.getContent(), '# Linked');
});

test("a linked file goes the host's way when it has one, with its line and section", async () => {
  const opened = [];
  const targets = { 'a.md': { filePath: '/docs/a.md', viewable: true }, 'a.js:3': { filePath: '/docs/a.js', line: 3, column: 1, viewable: true } };
  const { panel, click } = linkSetup({ openLinked: async (filePath, at) => opened.push([filePath, JSON.parse(JSON.stringify(at))]) }, targets);
  await click('a.md#set-up');
  await click('a.js:3');
  assert.deepEqual(opened, [
    ['/docs/a.md', { anchor: 'set-up' }],
    ['/docs/a.js', { line: 3, column: 1, anchor: '' }],
  ]);
  assert.equal(panel.filePath, '/docs/manual.md');
});

test('a linked file the host opens in a tab of its own shows its section in that tab', async () => {
  const targets = { 'a.md': { filePath: '/docs/a.md', viewable: true }, 'b.md': { filePath: '/docs/b.md', viewable: true } };
  const shown = [];
  const tab = (filePath) => ({ filePath, showAnchor: (anchor) => shown.push([filePath, anchor]) });
  const opened = [];
  // As Go to Definition opens a file (the Files tab, a session's panel, a project's editor).
  const viaOpenFile = linkSetup(
    {
      openFile: async (filePath, at) => {
        opened.push([filePath, { ...at }]);
        return tab(filePath);
      },
    },
    targets,
  );
  await viaOpenFile.click('a.md#set-up');
  // The host's own way for links (Plans: in a tab of the Files tab).
  const viaOpenLinked = linkSetup({ openLinked: async (filePath) => tab(filePath) }, targets);
  await viaOpenLinked.click('b.md#usage');
  assert.deepEqual(opened, [['/docs/a.md', { line: undefined, column: undefined }]]);
  assert.deepEqual(shown, [
    ['/docs/a.md', 'set-up'],
    ['/docs/b.md', 'usage'],
  ]);
  assert.equal(viaOpenFile.panel.filePath, '/docs/manual.md');
  assert.equal(viaOpenLinked.panel.filePath, '/docs/manual.md');
});

test('a linked file the host leaves to the viewer opens in it', async () => {
  const { panel, click } = linkSetup({ openFile: async () => false }, { 'a.md': { filePath: '/docs/a.md', viewable: true } });
  await click('a.md');
  assert.equal(panel.filePath, '/docs/a.md');
  assert.equal(panel.getContent(), '# Linked');
});

test('web addresses, folders, files with no preview and missing files', async () => {
  const targets = { 'sub/': { filePath: '/docs/sub', directory: true }, 'tool.bin': { filePath: '/docs/tool.bin', viewable: false } };
  const { panel, calls, alerts, click } = linkSetup({}, targets);
  await click('https://example.com/');
  await click('sub/');
  await click('tool.bin');
  await click('nope.md');
  assert.deepEqual(
    calls.filter(([kind]) => kind !== 'resolve'),
    [
      ['external', 'https://example.com/'],
      ['folder', '/docs/sub'],
      ['reveal', '/docs/tool.bin'],
    ],
  );
  assert.deepEqual(alerts, ['nope.md was not found']);
  assert.equal(panel.filePath, '/docs/manual.md');
});

test('a section link scrolls the preview to its heading', () => {
  const { panel, calls } = linkSetup({});
  const heading = (text, top) => ({ textContent: text, getBoundingClientRect: () => ({ top }) });
  const headings = [heading('Manual', 100), heading('Before you start', 460)];
  panel.previewMode = true;
  panel.previewEl.scrollTop = 20;
  panel.previewEl.getBoundingClientRect = () => ({ top: 60 });
  panel.previewEl.querySelectorAll = (selector) => (selector.startsWith('h1') ? headings : []);
  panel._onPreviewClick({ target: { closest: () => ({ getAttribute: () => '#before-you-start' }) }, preventDefault() {} });
  assert.equal(panel.previewEl.scrollTop, 420);
  assert.deepEqual(calls, []);
});

test('change marks are measured from the staged copy, else from the text as first opened', async () => {
  const { panel, api, context } = setup();
  const bases = [];
  context.window.cmSetChangeBase = (_view, base) => bases.push(base);
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  let staged = 'staged';
  api.getFileChangeBase = async () => ({ base: staged });
  panel.open('Code', '/app.js', 'opened');
  await settle();
  assert.equal(bases.at(-1), 'staged');
  staged = null;
  panel.open('Code', '/app.js', 'opened again');
  await settle();
  assert.equal(bases.at(-1), 'opened', 'the same file keeps the text it was first opened with');
  panel.open('Other', '/other.js', 'other');
  await settle();
  assert.equal(bases.at(-1), 'other');
});

test('a save takes the change marks away: they are measured from the saved text', async () => {
  const { panel, api, context } = setup();
  const bases = [];
  context.window.cmSetChangeBase = (_view, base) => bases.push(base);
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  api.getFileChangeBase = async () => ({ base: 'staged' });
  panel.open('Code', '/app.js', 'opened');
  await settle();
  assert.equal(bases.at(-1), 'staged');
  await panel._save();
  await settle();
  assert.equal(bases.at(-1), panel.getContent(), "the saved text is the base, not git's copy");
  await panel._refreshChangeBase();
  await settle();
  assert.equal(bases.at(-1), panel.getContent(), 'a later refresh keeps it');
  panel.open('Other', '/other.js', 'other');
  await settle();
  assert.equal(bases.at(-1), 'staged', 'another file starts from git again');
});

test('an autosaving pad has no change marks', async () => {
  const { panel, api, context } = setup({ autosaveMs: 1000 });
  const bases = [];
  context.window.cmSetChangeBase = (_view, base) => bases.push(base);
  api.getFileChangeBase = async () => ({ base: 'staged' });
  panel.open('Note', '/note.md', 'text');
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(bases, []);
});

/** A panel whose page can format Markdown, as the app's pages can (marked and DOMPurify). */
function markdownSetup(options) {
  const env = setup(options);
  env.window.marked = require('marked').marked;
  env.window.DOMPurify = require('dompurify')(env.window);
  return env;
}

test('a Markdown file opens formatted when no choice is saved and the host asks for it', () => {
  const { panel } = markdownSetup({ storageKey: 'markdownPreviewMode', previewByDefault: true });
  panel.open('notes.md', '/docs/notes.md', '# Notes\n');
  assert.equal(panel.previewMode, true);
});

test('without the host asking, a Markdown file with no saved choice opens as its source', () => {
  const { panel } = setup({ storageKey: 'notePreviewMode' });
  panel.open('notes.md', '/docs/notes.md', '# Notes\n');
  assert.equal(panel.previewMode, false);
});

test('a saved Source choice wins over the default', () => {
  const { panel, window } = setup({ storageKey: 'markdownPreviewMode', previewByDefault: true });
  window.localStorage.setItem('markdownPreviewMode', 'false');
  panel.open('notes.md', '/docs/notes.md', '# Notes\n');
  assert.equal(panel.previewMode, false);
});

test('a .markdown file is Markdown', () => {
  const { panel } = markdownSetup({ storageKey: 'markdownPreviewMode', previewByDefault: true });
  panel.open('notes.markdown', '/docs/notes.markdown', '# Notes\n');
  assert.equal(panel.previewMode, true);
});

test("a relative image of a Markdown file shows from the file's folder", () => {
  const { panel } = markdownSetup({ storageKey: 'markdownPreviewMode', previewByDefault: true });
  panel.open('README.md', '/docs/guide/README.md', '# Guide\n\n![logo](img/logo.png)\n');
  assert.equal(panel.previewEl.querySelector('img').getAttribute('src'), 'file:///docs/guide/img/logo.png');
});
