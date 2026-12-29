// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the server's log is, under its data folder.
import path from 'node:path';

/** The server's own folder of a data folder: its profile, its keys, its marks and its log. */
export const ownFolder = (dataDir: string): string => path.join(dataDir, 'server');

export const logFileOf = (dataDir: string): string => path.join(ownFolder(dataDir), 'logs', 'main.log');
