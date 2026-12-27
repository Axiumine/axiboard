// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files and folders the parts of the projects (projects.ts) look at, and the words they share.

import fs from 'fs';
import os from 'os';
import path from 'path';

export function isDirectory(p: string): boolean {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

export function isFile(p: string): boolean {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

export function readTextOrEmpty(filePath: string): string {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return '';
  }
}

export function writeIfMissing(filePath: string, content: string): boolean {
  if (fs.existsSync(filePath)) return false;
  fs.writeFileSync(filePath, content, 'utf8');
  return true;
}

export function dataDir(): string {
  return process.env['AXIBOARD_DATA_DIR'] ? path.resolve(process.env['AXIBOARD_DATA_DIR']) : path.join(os.homedir(), '.axiboard');
}

/** A value as it is put into a message. */
export const shown = (value: unknown): string => String(value);

/** A value that is left out, or empty, is null. */
export const orNull = <T>(value: T): NonNullable<T> | null => value || null;

export const PROJECT_STATUSES = new Set(['active', 'done']);
export const BRANCH_NAME_RE = /^(?!-)[A-Za-z0-9._/-]+$/;
