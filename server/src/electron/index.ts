// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The stand-in for the `electron` module: esbuild puts it in the engine's bundle in place of the real one
// (scripts/build.mjs). What src/main uses of Electron is here, for a process with no display.
export { app } from './app';
export { BrowserWindow, webContents } from './window';
export { dialog } from './dialog';
export { Notification } from './notification';
export { powerSaveBlocker } from './power-save';
export { safeStorage } from './safe-storage';
export { autoUpdater, clipboard, desktopCapturer, globalShortcut, ipcMain, Menu, nativeImage, nativeTheme, net, powerMonitor, protocol, screen, session, ShareMenu, shell, systemPreferences } from './absent';
export { utilityProcess } from './utility-process';
