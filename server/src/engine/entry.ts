// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The entry of the engine's bundle, dist/out/main/engine.js.
import { app, dialog } from '../electron';
import { choosing, onDialog } from '../electron/dialog';
import { onAlert } from '../electron/notification';
import { autoUpdater } from '../electron/updater';
import { boot } from './boot';
import desktop from './desktop.cjs';

export const start = (): ReturnType<typeof boot> => boot({ desktop, app, dialog, onDialog, choosing, onAlert, onRestart: autoUpdater.onRestart, stopUpdate: autoUpdater.stopDownload });
