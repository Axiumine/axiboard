// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/web-page.ts that test/web-page.test.js leaves out: an address that is not one for the Lens, and the
// menu of a right click in a page (shown when it has items, not when it has none).
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const webPage = require(srcPaths.file('web-page'));

test('an address that is no address is not the Lens', () => {
  assert.equal(webPage.isLensUrl('http://['), false);
  assert.equal(webPage.isLensUrl('not an address'), false);
  assert.equal(webPage.isLensUrl('http://localhost:5173/'), true);
  assert.equal(webPage.isLensUrl('http://localhost:80/'), false, 'a port of its own');
});

test('a right click in a page opens the menu it has items for, and nothing when it has none', () => {
  const app = new EventEmitter();
  const session = { fromPartition: () => ({ setPermissionRequestHandler() {}, setPermissionCheckHandler() {} }) };
  const built = [];
  const popups = [];
  const written = [];
  webPage.setupWebPages({
    app,
    session,
    shell: { openExternal: () => Promise.resolve() },
    clipboard: { writeText: (text) => written.push(text) },
    Menu: {
      buildFromTemplate: (items) => {
        built.push(items);
        return { popup: () => popups.push(items.length) };
      },
    },
    log: { warn() {} },
  });
  const guest = new EventEmitter();
  guest.getType = () => 'webview';
  guest.setWindowOpenHandler = () => {};
  app.emit('web-contents-created', {}, guest);
  guest.emit('context-menu', {}, { linkURL: 'https://example.com/docs', pageURL: 'https://example.com/' });
  assert.equal(popups.length, 1);
  guest.emit('context-menu', {}, { linkURL: 'javascript:alert(1)' });
  assert.equal(popups.length, 1, 'no items, no menu');
  const copy = built[0].find((item) => /copy/i.test(String(item.label)) && typeof item.click === 'function');
  copy.click();
  assert.equal(written.length, 1);
});
