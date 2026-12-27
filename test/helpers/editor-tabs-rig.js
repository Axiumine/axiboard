// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor tabs of the viewer on a fake page, for test/editor-tabs*.test.js.
const vm = require('node:vm');

// The tabs are React (EditorTabsView.tsx): they run in a jsdom window. Its
// element lists answer as the arrays of the fake DOM this test had did
// (children.map, find, some, indexOf), so the assertions read them as before.
const { JSDOM } = require('jsdom');

const ARRAY_METHODS = ['map', 'find', 'some', 'every', 'filter', 'indexOf', 'includes', 'forEach'];

/** The tabs (and, with `panel`, the file panel; with `project`, the project's Files tab) over a stand-in viewer. */
function setup({ panel = false, project = false, stored = new Map(), drafts = new Map(), files = {} } = {}) {
  const panels = [];
  class FakePanel {
    constructor(host, opts) {
      this.opts = opts;
      this.filePath = '';
      this.editorView = null;
      this.toolbar = { closeBtn: {} };
      this.opens = 0;
      panels.push(this);
    }
    open(_title, filePath, content, preview = {}) {
      const draft = drafts.get(filePath);
      this.opens++;
      this.filePath = filePath;
      this.saved = content;
      this.content = draft ? draft.content : content;
      this.missing = !!preview.missing;
      this.editorView = { requestMeasure() {}, focus() {}, destroy() {} };
    }
    type(text) {
      this.content = text;
      this.opts.onDirtyChange?.(true);
    }
    isDirty() {
      return this.content !== this.saved;
    }
    async confirmLeave() {
      return this.answer !== 'cancel';
    }
    goToLocation(line) {
      this.line = line;
    }
    async relocate(_title, filePath) {
      this.filePath = filePath;
    }
    dispose({ discard = false } = {}) {
      this.disposed = true;
      this.discarded = discard;
    }
  }
  const alerts = [];
  const answers = [];
  const listeners = {};
  const dom = new JSDOM('<!DOCTYPE html><body><div id="terminal-area"><div id="terminals"></div></div></body>', { runScripts: 'outside-only' });
  const context = dom.getInternalVMContext();
  const { window } = dom;
  for (const name of ARRAY_METHODS) {
    for (const List of [window.HTMLCollection, window.NodeList]) {
      if (!List.prototype[name]) Object.defineProperty(List.prototype, name, { value: Array.prototype[name], configurable: true });
    }
  }
  // An element made and not yet in the page is still found by its id, as the fake DOM found it.
  const created = [];
  const doc = window.document;
  const createElement = doc.createElement.bind(doc);
  const getElementById = doc.getElementById.bind(doc);
  doc.createElement = (tag = 'div', options) => {
    const el = createElement(tag, options);
    created.push(el);
    return el;
  };
  doc.getElementById = (id) => getElementById(id) || created.find((el) => el.id === id) || null;
  const element = () => doc.createElement('div');
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key) => (stored.has(key) ? stored.get(key) : null),
      setItem: (key, value) => stored.set(key, String(value)),
      removeItem: (key) => stored.delete(key),
    },
  });
  window.alert = (message) => alerts.push(message);
  window.requestAnimationFrame = () => {};
  // Every script's listener of a type is called, as a window calls them.
  context.addEventListener = (type, callback) => {
    const before = listeners[type];
    listeners[type] = before
      ? (event) => {
          before(event);
          callback(event);
        }
      : callback;
  };
  context.ViewerPanel = FakePanel;
  context.api = new Proxy(
    {
      getDraft: (filePath) => drafts.get(filePath) || null,
      mcpDiffResponse: (...args) => {
        answers.push(args);
        return Promise.resolve(true);
      },
      readFileForPanel: async (filePath) => (filePath in files ? { ok: true, content: files[filePath] } : { ok: false, error: 'gone' }),
      readProjectFile: async (root, rel) => (`${root}/${rel}` in files ? { ok: true, content: files[`${root}/${rel}`], filePath: `${root}/${rel}` } : { ok: false, error: 'gone' }),
    },
    { get: (target, name) => target[name] || (() => {}) },
  );
  vm.runInContext(
    require('../../testing/viewer-classic').viewerScript({
      names: [
        'editorTabLabels',
        'editorRelativePath',
        'editorProjectRoot',
        'editorProjectName',
        'editorTabsToClose',
        'editorPinnedFirst',
        'editorTabsAfterPin',
        'editorFileName',
        'storedEditorTabs',
        'announceEditorTabs',
        'closeFileInEditors',
        'editorTabSyntax',
        'editorTabsInstances',
        'bindEditorTabsDrafts',
        'EDITOR_TAB_VALID_ICON',
        'EDITOR_TAB_INVALID_ICON',
      ],
      windowNames: ['EditorTabs', 'editorTabLabels', 'editorTabsToClose', 'editorTabsAfterPin', 'editorRelativePath', 'editorProjectRoot', 'storedEditorTabs', 'closeFileInEditors'],
    }),
    context,
  );
  if (panel) {
    // The explorers' path helpers (remapFileActionPath…).
    vm.runInContext(require('../../testing/viewer-classic').viewerScript({ names: ['projectEntryPath', 'remapFileActionPath', 'remapFileActionRelative', 'openUnsupportedFile', 'fileEntryMenuItems', 'bindFileEntryMenu'] }), context);
    context.openUnsupportedFile = async () => false;
    vm.runInContext(require('../../testing/file-panel-classic').filePanelScript({ names: ['initFilePanel', 'switchPanel', 'openFileInPanel', 'openDiffTab', 'openFileTab', 'handleClose', 'applyBrowserFileAction'], install: ['installFilePanel'] }), context);
    context.initFilePanel();
  }
  const run = (code) => vm.runInContext(code, context);
  let pages = null;
  if (project) {
    const projects = ['a', 'b'].map((id) => ({ id, name: id.toUpperCase(), root: `/w/${id}`, folders: [] }));
    // The project page on screen, and the place its Files tab keeps for the editor.
    pages = { shown: 'a', hosts: new Map(projects.map((p) => [p.id, doc.body.appendChild(element())])) };
    Object.assign(context, {
      projectsUi: { files: new Map() },
      cachedProjectTreeAll: { projects },
      findTreeProject: (id) => projects.find((p) => p.id === id),
      selectedProject: () => projects.find((p) => p.id === pages.shown),
      projectViewer: {
        querySelector: (selector) => (selector === '#ws-editor' ? pages.hosts.get(pages.shown) : null),
        querySelectorAll: () => [],
      },
      pathBasename: (p) => String(p).split('/').filter(Boolean).pop(),
    });
    vm.runInContext(require('../../testing/viewer-classic').viewerScript({ names: ['projectEntryPath', 'remapFileActionPath', 'remapFileActionRelative', 'openUnsupportedFile', 'fileEntryMenuItems', 'bindFileEntryMenu'] }), context);
    // The Files tab is TypeScript now (views/project-files/files-tab.ts): its exports as the globals the classic script declared.
    vm.runInContext(
      require('../../testing/project-files-classic').projectFilesScript({
        names: ['projectEditors', 'openFileInProjectEditor', 'ensureProjectEditor', 'showProjectEditorTab', 'applyProjectFileAction', 'filesState', 'leaveFilesViewForWindow', 'takeFilesViewFromMain', 'currentFilesRoot', 'projectTreeReveal'],
      }),
      context,
    );
  }
  const editor = (id) => run('projectEditors').get(id);
  const openIn = async (id, rel) => {
    pages.shown = id;
    await context.openFileInProjectEditor(context.findTreeProject(id), rel, { root: `/w/${id}` });
  };
  const pathsOf = (id) => Array.from(editor(id).tabs.tabs, (tab) => tab.path);
  const labelsOf = (id) => editor(id).tabs.bar.children.map((tab) => tab.children[1].textContent);
  const state = (id) => run('filePanelState').get(id);
  const tabsOf = (id) => state(id).editors.tabs.map((tab) => tab.path);
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  return { context, panels, alerts, answers, stored, drafts, files, listeners, state, tabsOf, settle, pages, editor, openIn, pathsOf, labelsOf };
}

module.exports = { setup };
