// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The viewer panel on a fake page, for test/viewer-panel*.test.js.
const srcPaths = require('../../testing/paths');
const fs = require('node:fs');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

// The panel runs in a jsdom page (it is a React tree now: the Markdown preview, the notice and
// conflict bars, the frames and the JSON reader are elements React renders), with
// the real viewer toolbar. The stubs are what main and the editor bundle give it.
function setup(options = {}) {
  const dom = new JSDOM('<!DOCTYPE html><body></body>', { runScripts: 'outside-only', url: 'http://localhost/' });
  const { window } = dom;
  const { document } = window;
  Object.defineProperty(window.navigator, 'platform', { value: 'MacIntel', configurable: true });
  const revoked = [];
  let nextUrl = 0;
  let saved = 0;
  const revealed = [];
  const alerts = [];
  const api = { platform: 'darwin', watchFile() {}, unwatchFile() {}, revealFile: (filePath) => revealed.push(filePath) };
  const storage = window.localStorage;
  const stored = { get: (key) => storage.getItem(key) ?? undefined };
  window.alert = (message) => alerts.push(message);
  window.URL.createObjectURL = () => `blob:${++nextUrl}`;
  window.URL.revokeObjectURL = (url) => revoked.push(url);
  Object.assign(window, {
    api,
    JsoncParser: require('jsonc-parser'),
    createEditableViewer: (_el, content, _name, { onChange } = {}) => ({
      state: { doc: { toString: () => content, length: content.length } },
      // Like CodeMirror: every change of the text, typed or loaded, is an update.
      dispatch({ changes }) {
        if (changes) {
          content = changes.insert;
          this.state.doc.length = content.length;
          onChange?.();
        }
      },
      requestMeasure() {
        this.measured = (this.measured || 0) + 1;
      },
      destroy() {
        this.destroyed = true;
      },
    }),
  });
  const context = dom.getInternalVMContext();
  vm.runInContext(fs.readFileSync(srcPaths.file('public/markdown-links.js'), 'utf8'), context);
  // terminal-zoom (src/renderer/terminal, TypeScript), as the classic script it was (file-window.html's islands bundle).
  vm.runInContext(require('../../testing/terminal-classic').terminalScript({ names: ['clampTerminalFontSize', 'terminalFontSize', 'terminalInitialRows', 'isTerminalZoomWheel', 'createTerminalZoomSteps', 'setTerminalFontSize', 'createZoomWheelListener', 'createTerminalZoomAddon'] }), context);
  vm.runInContext(require('../../testing/viewer-classic').viewerScript({ windowNames: ['ViewerPanel', 'createViewerToolbar'], install: ['installViewerPanelEvents'] }), context);
  const writes = [];
  const panel = new window.ViewerPanel(document.createElement('div'), {
    language: 'auto',
    copyPath: true,
    copyContent: true,
    onSave: async (filePath, content) => {
      saved++;
      writes.push([filePath, content]);
      return { ok: true };
    },
    ...options,
  });
  // The real toolbar (the panel imports it), noting the dirty dot and the Save flashes (a flash is not drawn).
  const toolbar = panel.toolbar;
  const setDirty = toolbar.setDirty;
  toolbar.setDirty = (dirty) => {
    toolbar.dirty = dirty;
    setDirty(dirty);
  };
  toolbar.flashSave = () => {
    toolbar.flashes = (toolbar.flashes || 0) + 1;
  };
  const media = { previewType: 'image', mimeType: 'image/png', base64: 'AAEC' };
  return { panel, toolbar: panel.toolbar, revoked, api, media, revealed, alerts, saved: () => saved, writes, stored, context, window, document };
}

module.exports = { setup };
