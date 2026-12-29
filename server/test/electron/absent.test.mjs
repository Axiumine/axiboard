// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The stand-in as a whole: what needs a desktop refuses, what only tells something does nothing.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as electron from '../../src/electron/index.ts';
import { lenient } from '../../src/electron/lenient.ts';
import { autoUpdater } from '../../src/electron/updater.ts';

test('the screen, pictures and helper processes refuse', async () => {
  const { screen, nativeImage, desktopCapturer, utilityProcess } = electron;
  assert.deepEqual(screen.getAllDisplays(), []);
  for (const ask of [screen.getPrimaryDisplay, screen.getDisplayNearestPoint, screen.getCursorScreenPoint, nativeImage.createFromBitmap, nativeImage.createFromBuffer, nativeImage.createFromPath, utilityProcess.fork]) assert.throws(ask, /not on a server/);
  await assert.rejects(desktopCapturer.getSources(), /not on a server/);
});

test('no key, no microphone, no notification of the system', async () => {
  const { globalShortcut, systemPreferences, powerMonitor, powerSaveBlocker, Notification } = electron;
  assert.equal(globalShortcut.register(), false);
  globalShortcut.unregister();
  assert.equal(globalShortcut.isRegistered(), false);
  assert.equal(systemPreferences.getMediaAccessStatus(), 'denied');
  assert.equal(await systemPreferences.askForMediaAccess(), false);
  assert.deepEqual([powerMonitor.getSystemIdleTime(), powerMonitor.getSystemIdleState()], [0, 'active']);
  assert.equal(powerSaveBlocker.start(), 0);
  powerSaveBlocker.stop();
  assert.equal(powerSaveBlocker.isStarted(), false);
  assert.equal(Notification.isSupported(), false);
  const notification = new Notification();
  notification.show();
  notification.close();
});

test('menus, protocols, sessions, the clipboard and the sheets take what they are told', async () => {
  const { Menu, protocol, session, clipboard, ShareMenu, ipcMain, nativeTheme, autoUpdater: squirrel } = electron;
  assert.deepEqual(Menu.buildFromTemplate([]), { template: [] });
  Menu.setApplicationMenu();
  protocol.registerSchemesAsPrivileged();
  protocol.handle();
  session.fromPartition().setPermissionRequestHandler();
  session.defaultSession.clearCache();
  assert.equal(clipboard.readText(), '');
  clipboard.writeText();
  clipboard.clear();
  new ShareMenu().popup();
  ipcMain.handle();
  ipcMain.removeHandler();
  assert.equal(nativeTheme.themeSource, 'system');
  assert.equal(squirrel.listenerCount('before-quit-for-update'), 0);
  assert.equal(autoUpdater.isUpdaterActive(), false);
});

test('the net is the one of Node, and the shell opens nothing', async (t) => {
  const { net, shell } = electron;
  const fetched = t.mock.method(globalThis, 'fetch', () => Promise.resolve('answer'));
  assert.equal(await net.fetch('https://example.test/'), 'answer');
  assert.equal(fetched.mock.calls.length, 1);
  await assert.rejects(shell.openExternal(), /not on a server/);
  assert.match(await shell.openPath(), /not on a server/);
  shell.showItemInFolder();
  assert.equal(typeof shell.trashItem, 'function');
});

test('a lenient object is never taken for a promise', async () => {
  const object = lenient({ known: 1 });
  assert.equal(object.known, 1);
  assert.equal(object.unknown(), undefined);
  assert.equal(object.then, undefined);
  assert.equal(object[Symbol.iterator], undefined);
  const settled = await new Promise((resolve) => setImmediate(resolve, object));
  assert.equal(settled, object);
});
