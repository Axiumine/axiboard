// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files of the drafts (file-drafts.ts): what one holds and how it is read.

import fs from 'fs';
import path from 'path';
import { fieldsOf } from '../common/unknown-values';

const MAX_PATH_LENGTH = 4096;

interface Draft {
  filePath: string;
  content: string;
  base: string;
  /** The user picked the kind of line end the content has, and no save has written it. */
  eolChosen?: true;
  updatedAt?: string;
}

function isFilePath(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_PATH_LENGTH && path.isAbsolute(value);
}

/** The draft a file's text holds, or null when it is not one. */
function parseDraft(text: string): Draft | null {
  try {
    const { filePath, content, base, eolChosen, updatedAt } = fieldsOf(JSON.parse(text));
    if (!isFilePath(filePath) || typeof content !== 'string' || typeof base !== 'string') return null;
    return { filePath, content, base, ...(eolChosen === true ? { eolChosen } : {}), ...(typeof updatedAt === 'string' ? { updatedAt } : {}) };
  } catch {
    return null;
  }
}

/** The draft a file holds, or null when it is not one. */
function readDraft(file: string): Draft | null {
  try {
    return parseDraft(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/** Every draft of the folder; none when it cannot be read. */
function readDrafts(dir: string): Draft[] {
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  return names
    .filter((name) => name.endsWith('.json'))
    .map((name) => readDraft(path.join(dir, name)))
    .filter((draft): draft is Draft => draft !== null);
}

export { isFilePath, parseDraft, readDraft, readDrafts };
export type { Draft };
