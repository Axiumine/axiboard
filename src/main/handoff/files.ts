// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The copies of the conversations that other sessions continue, one file for
// each, `<data folder>/handoffs/<sessionId>.md`: in the data folder, so that
// none ends up in a commit, and for the user alone. They go after a while, and
// with their project (maintenance/project-data.ts).
import fs from 'node:fs';
import path from 'node:path';
import { writeFileThrough } from '../atomic-write';
import { messageIn } from '../../common/unknown-values';

// An id is a file's name: nothing of it may lead out of the folder.
const ID_PATTERN = /^[\w-]+$/;

/** A copy that cannot be removed now is tried again at the next cleaning. */
function drop(file: string): void {
  try {
    fs.rmSync(file, { force: true });
  } catch (err) {
    console.error('[handoff] could not remove a copy of a conversation', messageIn(err));
  }
}

export function createHandoffFiles(dataDir: string, folder = 'handoffs') {
  const dir = path.join(dataDir, folder);
  /** Where the copy of a session's conversation is; null for what cannot be an id. */
  const pathOf = (sessionId: string): string | null => (ID_PATTERN.test(sessionId) ? path.join(dir, `${sessionId}.md`) : null);
  return {
    pathOf,
    write(sessionId: string, text: string): string {
      const file = pathOf(sessionId);
      if (!file) throw new Error(`Not a session id: ${JSON.stringify(sessionId)}.`);
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      writeFileThrough(file, text, 0o600);
      return file;
    },
    remove(sessionIds: readonly string[]): void {
      for (const sessionId of sessionIds) {
        const file = pathOf(sessionId);
        if (file) drop(file);
      }
    },
    removeOlderThan(ms: number, now: number): void {
      for (const name of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
        const file = path.join(dir, name);
        const written = fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs;
        if (written !== undefined && written < now - ms) drop(file);
      }
    },
  };
}

export type HandoffFiles = ReturnType<typeof createHandoffFiles>;
