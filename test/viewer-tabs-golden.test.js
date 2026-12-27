// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor tabs of the viewer, pinned by goldens (test/viewer-golden.test.js says how).
'use strict';
const test = require('node:test');
const { skip, check, loadIndex, makeStubs, makeApi, viewerResults, compact, shot, done, text } = require('./helpers/viewer-golden-rig');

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
      cachedProjectTreeAll: {
        projects: [
          { id: 'p1', name: 'Demo Shop', root: SHOP, folders: [] },
          { id: 'p2', name: 'Demo Libs', root: LIBS, folders: [] },
        ],
      },
      fileIconHtml: (name) => `<i class="file-icon" data-name="${name}"></i>`,
      showContextMenu: (items, position) => {
        menus.push({ items, position });
      },
      gitChangesConfirm: async (options) => {
        confirms.push(options);
        return answers.confirm;
      },
    },
    beforeScripts: (env) => stubs.prepare(env),
  });
  const win = legacy.window;
  const host = legacy.document.createElement('div');
  host.id = 'tabs-host';
  legacy.document.body.appendChild(host);
  const events = [];
  const make = () => {
    const tabs = new win.EditorTabs(host, {
      storageKey,
      createPanel: (element, tab, shared) =>
        new win.ViewerPanel(element, {
          ...shared,
          copyPath: true,
          copyContent: true,
          language: 'auto',
          storageKey: 'markdownPreviewMode',
          onSave: (file, content, options) => win.api.saveFileForPanel(file, content, options),
          onClose: () => tabs.close(tab),
        }),
      onSelect: async (tab) => {
        if (!tab.loaded) {
          const result = await win.api.readFileForPanel(tab.path);
          if (!result.ok) return;
          tabs.fill(tab, result.content, result);
        }
        tabs.activate(tab);
      },
      projectName: (tab) => win.editorProjectRoot(tab.path)?.name || '',
      onActivate: (tab) => events.push({ activate: tab ? tab.path : null }),
      onRemove: (tab) => events.push({ remove: tab.path }),
      onEmpty: () => events.push({ empty: true }),
    });
    return tabs;
  };
  const w = { legacy, stubs, root: '#tabs-host', make, menus, confirms, answers, events, tabs: null };
  w.tabs = make();
  return w;
}

const menuView = (menu) =>
  menu && {
    position: menu.position,
    items: menu.items.map((item) => {
      if (item.sep) return '---';
      if (item.head) return { head: item.head };
      return compact({ label: item.label, disabled: item.disabled || undefined, danger: item.danger || undefined, icon: item.icon ? true : undefined });
    }),
  };
const tabsView = (w) => w.tabs.tabs.map((tab) => ({ path: tab.path, pinned: tab.pinned, loaded: tab.loaded, kept: tab.kept, used: tab.used, dirty: w.tabs.isDirty(tab) }));
const tabShot = (w, more = {}) => shot(w, w.root, { tabs: tabsView(w), events: w.events.splice(0), confirms: w.confirms.splice(0), active: w.tabs.active?.path ?? null, ...more });
const tabSelector = (file) => `.editor-tab[title^="${file}"]`;

test('editor tabs: open, edit, close, pin, menus, mirror and restore', { skip }, async () => {
  const w = await openTabs();
  const { legacy, stubs } = w;
  let tabs = w.tabs;
  const out = { empty: tabShot(w) };
  const open = async (file) => {
    const tab = tabs.add(file);
    await tabs.select(tab);
    return tab;
  };

  const files = [`${SHOP}/src/app.js`, `${SHOP}/lib/app.js`, `${LIBS}/app.js`, `${SHOP}/README.md`];
  for (const file of files) await open(file);
  out.fourOpen = tabShot(w);

  // Clicking a tab shows it.
  await legacy.click(tabSelector(files[0]));
  out.clickedFirst = tabShot(w);

  // Typing marks the tab; a close asks.
  const editorOf = (file) => stubs.editors.filter((e) => e.opts.filename === file).pop().view;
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
  const item = (label) => menu.items.find((i) => i.label === label);
  await item('Copy Path').onClick();
  await item('Copy Relative Path').onClick();
  await item('Open in New Window').onClick();
  await item('Close Others').onClick();
  out.afterMenuActions = tabShot(w);
  await legacy.dispatch(tabSelector(files[3]), 'keydown', { key: 'F10', shiftKey: true }, 'KeyboardEvent');
  out.menuOfPinnedByKeyboard = tabShot(w, { menu: menuView(w.menus.pop()) });
  out.openInWindowFailed = await (async () => {
    legacy.fake.setResult('openFileWindow', Promise.resolve(false));
    await tabs.openInWindow(tabs.find(files[3]));
    legacy.fake.setResult('openFileWindow', Promise.resolve(true));
    return tabShot(w);
  })();

  // Several files again, then Close Others / Right / Saved / All.
  for (const file of [files[0], files[1], files[2]]) await open(file);
  editorOf(files[2]).type('export const libs = 33;\n');
  const closeWith = async (target, label) => {
    const items = tabs.menuItems(tabs.find(target));
    await items.find((i) => i.label === label).onClick();
    return tabShot(w, { closed: label });
  };
  out.closeToTheRight = await closeWith(files[0], 'Close to the Right');
  w.answers.confirmUnsavedChanges = 'discard';
  out.closeSaved2 = await closeWith(files[3], 'Close Saved');
  out.closeAllConfirmed = await closeWith(files[3], 'Close All…');

  // The files remembered, the draft of one, and the tabs back after a restart.
  tabs.destroy();
  w.legacy.localStorage.setItem(
    'editorTabs:demo',
    JSON.stringify({
      files: [
        { path: files[0], data: {}, used: 2 },
        { path: files[2], data: { root: LIBS }, used: 5, pinned: true },
        { path: files[3], data: {}, used: 3 },
      ],
    }),
  );
  legacy.fake.setResult('getDraft', (file) => (file === files[3] ? { base: '# Demo\n', content: '# Demo edited\n' } : null));
  w.tabs = w.make();
  tabs = w.tabs;
  out.restored = tabShot(w);
  out.restoredLastUsed = { lastUsed: w.tabs.lastUsed()?.path };
  await w.tabs.select(w.tabs.find(files[3]));
  out.restoredDraftOpened = tabShot(w);

  // Mirror: another editor's open files, in its order, its shown one last used.
  w.tabs.mirror([
    { path: files[0], data: {}, used: 9 },
    { path: `${SHOP}/config.json`, data: {}, used: 1, pinned: true },
  ]);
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
  const out = await w.legacy.run((win) => ({
    labelsOneProject: win.editorTabLabels([{ filePath: '/r/a/src/index.js' }, { filePath: '/r/a/test/index.js' }, { filePath: '/r/a/readme.md' }, { filePath: '/r/b/src/index.js' }]),
    labelsTwoProjects: win.editorTabLabels([
      { filePath: '/r/a/index.js', project: 'Alpha' },
      { filePath: '/r/b/index.js', project: 'Beta' },
      { filePath: '/r/a/only.js', project: 'Alpha' },
      { filePath: '/r/c/x/index.js', project: 'Beta' },
      { filePath: 'C:\\win\\dir\\file.txt', project: '' },
    ]),
    relativePath: [win.editorRelativePath('/r/a', '/r/a/src/x.js'), win.editorRelativePath('/r/a/', '/r/a/x.js'), win.editorRelativePath('/r/a', '/r/ab/x.js'), win.editorRelativePath('', '/x'), win.editorRelativePath('C:\\p', 'C:\\p\\sub\\f.txt'), win.editorRelativePath('/r/a', '/r/a')],
    projectRoot: [win.editorProjectRoot(`${SHOP}/src/x.js`), win.editorProjectRoot(`${LIBS}/y.js`), win.editorProjectRoot('/elsewhere/z.js')],
    toClose: (() => {
      const bar = [{ id: 1, pinned: true }, { id: 2 }, { id: 3, dirty: true }, { id: 4 }, { id: 5, pinned: true }];
      const dirty = (tab) => !!tab.dirty;
      const ids = (tabs) => tabs.map((t) => t.id);
      return Object.fromEntries(['close', 'others', 'right', 'saved', 'all', 'nothing'].map((action) => [action, ids(win.editorTabsToClose(bar, action, bar[2], dirty))]));
    })(),
    afterPin: (() => {
      const bar = [{ id: 1, pinned: true }, { id: 2 }, { id: 3 }, { id: 4 }];
      const pinned = win.editorTabsAfterPin(bar, bar[3], true).map((t) => [t.id, !!t.pinned]);
      const unpinned = win.editorTabsAfterPin(bar.slice(), bar[0], false).map((t) => [t.id, !!t.pinned]);
      return { pinned, unpinned };
    })(),
    stored: [
      win.storedEditorTabs('nothing'),
      ...['not json', JSON.stringify({ files: [{ path: '/a' }, { path: 5 }, {}] })].map((raw) => {
        win.localStorage.setItem('k', raw);
        return win.storedEditorTabs('k');
      }),
    ],
  }));
  check('viewer-editor-tabs-helpers', JSON.parse(JSON.stringify(out)));
  done(w);
});
