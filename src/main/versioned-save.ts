// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Text written over a file only while it still has the bytes that were read: the save of a phone
// (remote-files.ts saveProjectFile) and of the window's file panel (panel-save.ts).
import { isUtf8 } from 'node:buffer';
import fs from 'fs';
import { writeFileThrough } from './atomic-write';
import { sha1Hex } from './project-files';
import { NOT_UTF8 } from './text-bytes';
import { keepLineEnds } from './text-line-ends';

export interface SaveFailure {
  ok: false;
  error: string;
  code?: string;
  version?: string;
}

/** What a save answers when the file no longer has the bytes that were read: CHANGED, with the version it has now. */
export function changedAnswer(current: Buffer): SaveFailure {
  return { ok: false, code: 'CHANGED', error: 'The file changed on the computer', version: sha1Hex(current) };
}

/**
 * Replace the text of the file at `resolved`. With `expectedVersion` (the sha1 of what was read) the save
 * happens only if the file still has those bytes; otherwise nothing is written and the answer says CHANGED,
 * with the version now on disk. The size of the text is not limited here: a caller that limits it does so
 * before (the phone does, the window never has). A file that is not UTF-8 is refused: it was shown with
 * marks in place of its other characters, and the save would write those marks over them.
 */
export function saveText(resolved: string, content: string, expectedVersion?: string): { ok: true; version: string } | SaveFailure {
  const stat = fs.statSync(resolved);
  if (!stat.isFile()) return { ok: false, error: 'This is not a file' };
  const current = fs.readFileSync(resolved);
  if (expectedVersion !== undefined && sha1Hex(current) !== expectedVersion) return changedAnswer(current);
  if (!isUtf8(current)) return { ok: false, error: NOT_UTF8 };
  const text = keepLineEnds(current.toString('utf8'), content);
  // Whole or not at all: a full disk leaves the old text. A file with other names (hard links) is written where it is, so they all stay it.
  if (stat.nlink > 1) fs.writeFileSync(resolved, text, 'utf8');
  else writeFileThrough(resolved, text);
  return { ok: true, version: sha1Hex(Buffer.from(text, 'utf8')) };
}
