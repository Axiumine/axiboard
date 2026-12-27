// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');
const { viewerScript } = require('../testing/viewer-classic');

function createToolbar(platform, opts) {
  const dom = new JSDOM('<!DOCTYPE html><body></body>', { runScripts: 'outside-only' });
  const window = dom.window;
  window.api = { platform };
  Object.defineProperty(window.navigator, 'platform', { value: '', configurable: true });
  const context = dom.getInternalVMContext();
  vm.runInContext(viewerScript({ windowNames: ['createViewerToolbar', 'flashButtonText', 'toggleMarkdownPreview'] }), context);
  return window.createViewerToolbar(opts);
}

test('the reveal button sits right before the close button and names the platform file manager', () => {
  const toolbar = createToolbar('darwin', { preview: true, wrap: true, save: true, reveal: true, close: true });
  const controls = [...toolbar.el.children[1].children];
  assert.equal(controls.at(-2), toolbar.revealBtn);
  assert.equal(controls.at(-1), toolbar.closeBtn);
  assert.equal(toolbar.revealBtn.title, 'Reveal in Finder');
  assert.equal(toolbar.revealBtn.getAttribute('aria-label'), 'Reveal in Finder');
  assert.equal(createToolbar('win32', { reveal: true }).revealBtn.title, 'Reveal in Explorer');
  assert.equal(createToolbar('linux', { reveal: true }).revealBtn.title, 'Reveal in File Manager');
  assert.equal(createToolbar('darwin', { close: true }).revealBtn, null);
});

test('the share button sits right after Save and before Reveal', () => {
  const toolbar = createToolbar('darwin', { preview: true, wrap: true, save: true, share: true, reveal: true, close: true });
  const controls = [...toolbar.el.children[1].children];
  const at = (button) => controls.indexOf(button);
  assert.equal(at(toolbar.shareBtn), at(toolbar.saveBtn) + 1);
  assert.equal(at(toolbar.revealBtn), at(toolbar.shareBtn) + 1);
  assert.equal(toolbar.shareBtn.title, 'Share');
  assert.equal(toolbar.shareBtn.getAttribute('aria-label'), 'Share');
  assert.equal(createToolbar('darwin', { save: true, close: true }).shareBtn, null);
});
