// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The stand-in's windows: they say they have loaded, take anything, and go as the app quits.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { app } from '../../src/electron/app.ts';
import { BrowserWindow, webContents } from '../../src/electron/window.ts';

test('a window is hidden, keeps its size and says it has loaded after its listeners are set', async () => {
  const window = new BrowserWindow({ width: 1400, height: 900 });
  const loading = window.loadFile('/app/index.html');
  await once(window.webContents, 'did-finish-load');
  await loading;
  assert.equal(window.webContents.getURL(), 'file:///app/index.html');
  await window.loadURL('https://example.test/');
  assert.equal(window.webContents.getURL(), 'https://example.test/');
  assert.deepEqual(window.getBounds(), { width: 1400, height: 900 });
  window.setBounds({ x: 1, y: 2, width: 3, height: 4 });
  assert.deepEqual(window.getBounds(), { x: 1, y: 2, width: 3, height: 4 });
  assert.deepEqual([window.isVisible(), window.isFocused(), window.isMinimized(), window.isMaximized(), window.isFullScreen(), window.isDestroyed()], [false, false, false, false, false, false]);
  window.setTitle('nothing happens');
  window.webContents.setBackgroundThrottling(false);
  window.destroy();
});

test('its page answers what main.ts asks of one', async () => {
  const window = new BrowserWindow();
  const { webContents: page } = window;
  assert.deepEqual(window.getBounds(), { width: 800, height: 600 });
  assert.deepEqual([page.id, page.isDestroyed(), page.isLoading(), page.getType()], [window.id, false, false, 'window']);
  const sent = once(page, 'sent');
  page.send('anything', 1);
  assert.deepEqual(await sent, ['anything', [1]]);
  await assert.rejects(page.executeJavaScript('1'), /not on a server/);
  // Asked and not waited for, as main.ts does: no rejection is left unheard.
  void page.executeJavaScript('2');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(BrowserWindow.fromWebContents(page), window);
  assert.equal(BrowserWindow.fromWebContents({}), null);
  assert.equal(BrowserWindow.getFocusedWindow(), null);
  assert.ok(webContents.getAllWebContents().includes(page));
  assert.equal(webContents.fromId(page.id), page);
  assert.equal(webContents.fromId(-1), null);
  window.destroy();
});

test('closing destroys it once, and a quit destroys what is left, with no close event', () => {
  const [first, second] = [new BrowserWindow(), new BrowserWindow()];
  const events = [];
  for (const window of [first, second]) for (const name of ['close', 'closed']) window.on(name, () => events.push(name));
  first.close();
  first.destroy();
  app.closeWindows();
  assert.deepEqual(events, ['closed', 'closed']);
  assert.deepEqual(BrowserWindow.getAllWindows(), []);
});
