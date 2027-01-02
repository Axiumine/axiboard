// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project brief as the Files tab saves it: one text in two files, CLAUDE.md and AGENTS.md.
import { isUtf8 } from 'node:buffer';
import fs from 'fs';
import path from 'path';
import { writeFileThrough } from './atomic-write';
import { sha1Hex } from './project-files';
import { changedAnswer } from './versioned-save';
import { keepLineEnds } from './text-line-ends';
import { messageOf } from '../common/unknown-values';
import type { SaveFailure } from './versioned-save';

export const BRIEF_FILES = ['CLAUDE.md', 'AGENTS.md'];

/** The file the editor has open and the version it read: the save writes only over that one. A phone sends neither. */
export interface BriefRead {
  file?: string;
  version?: string;
}

/** The file that was open, of the two. */
const openFile = (root: string, read: BriefRead | undefined): string => path.join(root, BRIEF_FILES.find((file) => file === read?.file) ?? 'CLAUDE.md');

/** Writes one of the two, each line the editor did not touch with the end it had. */
const writeKept = (target: string, text: string): void => writeFileThrough(target, keepLineEnds(fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '', text));

/** Writes the brief, or answers why not: an agent may have written the file since the editor read it. */
export function writeBrief(root: string, content: string, read?: BriefRead): SaveFailure | { error: string } | null {
  const text = content.endsWith('\n') || content === '' ? content : `${content}\n`;
  try {
    const open = openFile(root, read);
    if (read?.version !== undefined && fs.existsSync(open)) {
      const current = fs.readFileSync(open);
      if (sha1Hex(current) !== read.version) return changedAnswer(current);
    }
    // Neither file is written over when one holds bytes the editor showed as marks.
    const damaged = BRIEF_FILES.find((file) => fs.existsSync(path.join(root, file)) && !isUtf8(fs.readFileSync(path.join(root, file))));
    if (damaged) return { error: `${damaged} is not UTF-8 text: saving the brief here would damage it` };
    for (const file of BRIEF_FILES) writeKept(path.join(root, file), text);
    return null;
  } catch (err) {
    return { error: `Could not write the brief: ${messageOf(err)}` };
  }
}

/** The brief as it is on disk once it is saved and its folder block is back, and the version the next save is held to. */
export function savedBrief(root: string, read?: BriefRead): { ok: true; content: string; version: string } {
  return { ok: true, content: fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8'), version: sha1Hex(fs.readFileSync(openFile(root, read))) };
}
