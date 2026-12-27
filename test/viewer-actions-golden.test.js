// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// File actions, the JSON reader and the viewer toolbar, pinned by goldens (test/viewer-golden.test.js says how).
'use strict';
const test = require('node:test');
const { skip, check, loadIndex, makeStubs, makeApi, viewerResults, compact, shot, done, DEMO } = require('./helpers/viewer-golden-rig');

// ── 12. File actions ────────────────────────────────────────────────────────

/** What the menu items say, and which of them can be run. */
const itemsView = (items) =>
  items.map((item) => {
    if (item.sep) return '---';
    if (item.head) return { head: item.head };
    return compact({ label: item.label, icon: item.icon ? true : undefined, disabled: item.disabled || undefined, danger: item.danger || undefined });
  });

test('file actions: the entry menu, its actions, the path helpers and unsupported files', { skip }, async () => {
  const out = {};
  const stubs = makeStubs();
  const shown = [];
  const log = [];
  const legacy = await loadIndex({
    api: makeApi(
      viewerResults({
        manageProjectEntry: (root, relative, action, name) => Promise.resolve(action === 'trash' && relative === 'broken' ? { ok: false, error: 'Permission denied' } : { ok: true, cancelled: action === 'trash' && relative === 'cancelled', changes: [{ action, relative, name }] }),
        writeClipboard: () => Promise.resolve(),
      }),
      'darwin',
    ),
    globals: {
      PICONS: new Proxy({}, { get: (_target, name) => (size) => `<i class="picon-${String(name)}-${size}"></i>` }),
      showContextMenu: (items, position) => {
        shown.push({ items, position });
      },
      showPromptDialog: async (options) => {
        log.push({ prompt: options });
        return 'renamed.js';
      },
      applyProjectFileAction: async (result) => {
        log.push({ applyProjectFileAction: result });
      },
      applyBrowserFileAction: async (result) => {
        log.push({ applyBrowserFileAction: result });
      },
      canManageBrowserEntry: (root, relative) => relative !== 'locked.js',
      ...stubs.globals,
    },
    beforeScripts: (env) => stubs.prepare(env),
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
    return Object.fromEntries(
      [
        ['file', fileEntry],
        ['folder', folderEntry],
        ['binary', binaryEntry],
        ['other', odd],
      ].map(([k, entry]) => [k, itemsView(win.fileEntryMenuItems(root, entry, open))]),
    );
  };
  out.menuDarwin = menus('darwin');
  out.menuWin32 = menus('win32');
  out.menuLinux = menus('linux');
  legacy.fake.setPlatform('linux');

  // Run every action of the file's menu.
  const items = win.fileEntryMenuItems(root, fileEntry, open);
  const run = async (label) => {
    await items.find((i) => i.label === label).onClick();
  };
  out.actions = {};
  for (const label of ['Open in editor / preview', 'Reveal in File Manager', 'Copy path', 'Copy relative path', 'Rename…', 'Move to Trash…']) {
    await run(label);
    out.actions[label] = { calls: legacy.fake.take(), log: log.splice(0).map((x) => JSON.parse(JSON.stringify(x))), dialogs: legacy.dialogs.splice(0) };
  }
  const folderItems = win.fileEntryMenuItems(root, folderEntry, open);
  await folderItems.find((i) => i.label === 'Open folder').onClick();
  out.actions['Open folder'] = { calls: legacy.fake.take(), log: log.splice(0) };
  // Refusals and failures.
  const locked = win.fileEntryMenuItems(root, { ...fileEntry, relativePath: 'locked.js' }, open);
  await locked.find((i) => i.label === 'Rename…').onClick();
  await locked.find((i) => i.label?.startsWith('Move to')).onClick();
  const broken = win.fileEntryMenuItems(root, { ...fileEntry, relativePath: 'broken', name: 'broken' }, open);
  await broken.find((i) => i.label?.startsWith('Move to')).onClick();
  const cancelled = win.fileEntryMenuItems(root, { ...fileEntry, relativePath: 'cancelled', name: 'cancelled' }, open);
  await cancelled.find((i) => i.label?.startsWith('Move to')).onClick();
  out.refusals = { calls: legacy.fake.take(), log: log.splice(0).map((x) => JSON.parse(JSON.stringify(x))), dialogs: legacy.dialogs.splice(0) };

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
  legacy.fake.setResult('openFileExternally', () => {
    throw new Error('launcher crashed');
  });
  out.openUnsupported.throws = await unsupported({ code: 'PREVIEW_UNAVAILABLE' });

  // The path helpers.
  const helpers = (platform) => {
    legacy.fake.setPlatform(platform);
    const change = {
      rename: { projectPath: root, relativePath: 'src/app.js', newRelativePath: 'src/main.js', filePath: `${root}/src/app.js`, newFilePath: `${root}/src/main.js` },
      folder: { projectPath: root, relativePath: 'src', newRelativePath: 'lib', filePath: `${root}/src`, newFilePath: `${root}/lib` },
      trash: { projectPath: root, relativePath: 'src', filePath: `${root}/src` },
      otherRoot: { projectPath: root, relativePath: 'src/app.js', newRelativePath: 'app.js', newProjectPath: '/home/user/demo-libs', filePath: `${root}/src/app.js`, newFilePath: '/home/user/demo-libs/app.js' },
      several: {
        changes: [
          { projectPath: root, relativePath: 'docs', filePath: `${root}/docs` },
          { projectPath: root, relativePath: 'src', newRelativePath: 'lib', filePath: `${root}/src`, newFilePath: `${root}/lib` },
        ],
      },
    };
    const inputs = [`${root}/src/app.js`, `${root}/src/app.js/child`, `${root}/src/other.js`, `${root}/srcery.js`, `${root}/docs/a.md`, '', null, `${root.toUpperCase()}/SRC/APP.JS`];
    return {
      entryPath: [win.projectEntryPath('/home/user/demo-shop', 'src/app.js'), win.projectEntryPath('/home/user/demo-shop/', ''), win.projectEntryPath('C:\\p\\', 'a\\b')],
      remap: Object.fromEntries(Object.entries(change).map(([name, c]) => [name, inputs.map((value) => win.remapFileActionPath(value, c))])),
      relative: Object.fromEntries(Object.entries(change).map(([name, c]) => [name, ['src/app.js', 'src', 'src/x/y.js', 'docs', 'README.md', ''].map((rel) => win.remapFileActionRelative(root, rel, c))])),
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
  const legacy = await loadIndex({ globals: stubs.globals, beforeScripts: (env) => stubs.prepare(env) });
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
    errors: JSON.parse(JSON.stringify(['{"a": 1,,}', '{"a" 1}', '{a: 1}', '[1, 2', '{"a": 1} extra', '', '   ', '{"a": "unterminated', '{"a": 01}', '{"a": "\\x"}', '{"a": 1, // c\n"b": 2}', '\ufeff{"a": 1,}', '[' + '['.repeat(600), '{"a":\n\n  tru}'].map((source) => win.JsonReader.parseJsonForReader(source)))),
    jsonc: JSON.parse(JSON.stringify([win.JsonReader.parseJsonForReader('{"a": 1, // c\n "b": [1,],}', { comments: true }), win.JsonReader.parseJsonForReader('\ufeff{"a": 1}')])),
    lineColumn: [win.JsonReader.lineColumn('a\nbc\nd', 0), win.JsonReader.lineColumn('a\nbc\nd', 3), win.JsonReader.lineColumn('a\nbc\nd', 99)],
  };

  const container = legacy.document.createElement('div');
  container.id = 'reader';
  legacy.document.body.appendChild(container);
  const state = { open: null };
  const parsed = win.JsonReader.parseJsonForReader(sample);
  win.JsonReader.renderTree(container, parsed.root, state);
  const w = { legacy, stubs };
  const view = (more) => shot(w, '#reader', { open: [...state.open].sort(), ...more });
  out.rendered = view();

  const summaries = () => [...container.querySelectorAll('summary')];
  const summaryOf = (label) => summaries().find((s) => s.textContent.includes(label));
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
    copyPath: true,
    copyContent: true,
    preview: true,
    wrap: true,
    find: true,
    gotoLine: true,
    save: true,
    openExternal: true,
    share: true,
    reveal: true,
    fontSize: true,
    popOut: true,
    close: true,
    diffToggle: true,
  };
  for (const [name, platform, navigatorPlatform] of [
    ['darwin', 'darwin', 'MacIntel'],
    ['linux', 'linux', 'Linux x86_64'],
    ['win32', 'win32', 'Win32'],
  ]) {
    const stubs = makeStubs();
    const legacy = await loadIndex({
      api: makeApi(viewerResults(), platform),
      globals: stubs.globals,
      beforeScripts: (env) => stubs.prepare(env, { navigatorPlatform }),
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
      entry.bareKeys = Object.keys(bare)
        .filter((k) => bare[k] === null)
        .sort();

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
