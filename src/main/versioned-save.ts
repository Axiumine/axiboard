// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Text written over a file only while it still has the bytes that were read: the save of a phone
// (remote-files.ts saveProjectFile) and of the window's file panel (panel-save.ts).
import fs from 'fs';
import { sha1Hex } from './project-files';

interface SaveFailure {
  ok: false;
  error: string;
  code?: string;
  version?: string;
}

/**
 * Replace the text of the file at `resolved`. With `expectedVersion` (the sha1 of what was read) the save
 * happens only if the file still has those bytes; otherwise nothing is written and the answer says CHANGED,
 * with the version now on disk. The size of the text is not limited here: a caller that limits it does so
 * before (the phone does, the window never has).
 */
export function saveText(resolved: string, content: string, expectedVersion?: string): { ok: true; version: string } | SaveFailure {
  if (!fs.statSync(resolved).isFile()) return { ok: false, error: 'This is not a file' };
  if (expectedVersion !== undefined) {
    const current = sha1Hex(fs.readFileSync(resolved));
    if (current !== expectedVersion) return { ok: false, code: 'CHANGED', error: 'The file changed on the computer', version: current };
  }
  fs.writeFileSync(resolved, content, 'utf8');
  return { ok: true, version: sha1Hex(Buffer.from(content, 'utf8')) };
}
