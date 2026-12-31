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
  /** The session goes on under another id: its conversation may name the file of the old one, which stays with it. */
  moved(from: string, to: string): void;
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

/** `<id>.to` holds the id the session of `<id>.md` goes by now. */
const MOVED = '.to';

function textOfFile(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/** The ids whose session goes by `sessionId` now. */
const earlierIds = (folder: string, sessionId: string): string[] =>
  namesIn(folder)
    .filter((name) => name.endsWith(MOVED) && textOfFile(path.join(folder, name)) === sessionId)
    .map((name) => name.slice(0, -MOVED.length));

/** The session a file of the folder is of: `<id>.md`, a `<id>.md.<part>` being written, or `<id>.to`. */
const idOfName = (name: string): string => (name.endsWith(MOVED) ? name.slice(0, -MOVED.length) : name.slice(0, name.lastIndexOf('.md')));

/** `dir` is asked each time: the data folder of the app is known only once it runs. */
export function createAgentContextFiles(dir: () => string, now: () => number = Date.now): AgentContextFiles {
  return {
    write(sessionId, text) {
      // The id of a session comes from a window: it names a file, never a path.
      // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored, one repetition of 199 characters at most
      if (!NAME.test(sessionId)) throw new Error('This is not an id of a session.');
      const folder = dir();
      const file = path.join(folder, `${sessionId}.md`);
      writePrivate(folder, file, text);
      for (const earlier of earlierIds(folder, sessionId)) writePrivate(folder, path.join(folder, `${earlier}.md`), text);
      return file;
    },
    moved(from, to) {
      const folder = dir();
      // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored, one repetition of 199 characters at most
      if (!NAME.test(from) || !NAME.test(to) || !fs.existsSync(path.join(folder, `${from}.md`))) return;
      writePrivate(folder, path.join(folder, `${from}${MOVED}`), to);
    },
    sweep(exists) {
      const folder = dir();
      for (const name of namesIn(folder)) {
        const file = path.join(folder, name);
        const sessionId = idOfName(name);
        const movedTo = textOfFile(path.join(folder, `${sessionId}${MOVED}`));
        if (exists(sessionId) || (movedTo !== null && exists(movedTo)) || now() - fs.statSync(file).mtimeMs < SETTLING_MS) continue;
        fs.rmSync(file, { force: true });
      }
    },
  };
}
