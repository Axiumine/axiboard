// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The file each agent's session is told its context from: <userData>/agent-context/<session>.md, for this user only.
// Written again at every start, as Claude Code reads it when its process starts, and removed once its session is gone.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** A file this young is kept even when its session is not known: it may belong to a start that is under way. */
const SETTLING_MS = 10 * 60_000;

const NAME = /^[\w-][\w.-]{0,199}$/;

export interface AgentContextFiles {
  /** Writes the text of a session and says where it is. */
  write(sessionId: string, text: string): string;
  /** Removes the files of the sessions `exists` does not know. */
  sweep(exists: (sessionId: string) => boolean): void;
}

function writePrivate(folder: string, file: string, text: string): void {
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  fs.chmodSync(folder, 0o700);
  const temporary = `${file}.${crypto.randomUUID()}`;
  try {
    fs.writeFileSync(temporary, text, { mode: 0o600 });
    fs.renameSync(temporary, file);
  } catch (err) {
    fs.rmSync(temporary, { force: true });
    throw err;
  }
}

function namesIn(folder: string): string[] {
  try {
    return fs.readdirSync(folder);
  } catch {
    return []; // no session of an agent has started yet
  }
}

/** `dir` is asked each time: the data folder of the app is known only once it runs. */
export function createAgentContextFiles(dir: () => string, now: () => number = Date.now): AgentContextFiles {
  return {
    write(sessionId, text) {
      // The id of a session comes from a window: it names a file, never a path.
      if (!NAME.test(sessionId)) throw new Error('This is not an id of a session.');
      const folder = dir();
      const file = path.join(folder, `${sessionId}.md`);
      writePrivate(folder, file, text);
      return file;
    },
    sweep(exists) {
      const folder = dir();
      for (const name of namesIn(folder)) {
        const file = path.join(folder, name);
        // A file being written has a second part after '.md'.
        const sessionId = name.slice(0, name.lastIndexOf('.md'));
        if (exists(sessionId) || now() - fs.statSync(file).mtimeMs < SETTLING_MS) continue;
        fs.rmSync(file, { force: true });
      }
    },
  };
}
