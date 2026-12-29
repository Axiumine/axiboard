// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The stand-in for `electron-updater`: Axiboard Server does not update itself.
import { EventEmitter } from 'node:events';

export const autoUpdater = Object.assign(new EventEmitter(), { isUpdaterActive: (): boolean => false });
