// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What only the terminal interface keeps of its own, in the data folder: its prefix key.
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_PREFIX } from './prefix';
import { isPrefix } from './use-shell-actions';

export const preferencesFile = (dataDir: string): string => path.join(dataDir, 'server', 'interface.json');

const prefixOf = (stored: unknown): unknown => (typeof stored === 'object' && stored !== null && 'prefix' in stored ? stored.prefix : undefined);

export function readPrefix(file: string): string {
  try {
    const prefix = prefixOf(JSON.parse(fs.readFileSync(file, 'utf8')));
    return typeof prefix === 'string' && isPrefix(prefix) ? prefix : DEFAULT_PREFIX;
  } catch {
    return DEFAULT_PREFIX;
  }
}

export function writePrefix(file: string, prefix: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ prefix }, null, 2)}\n`);
}
