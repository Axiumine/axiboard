// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Two running sessions on one file: what each wrote since it started, and what each claimed with claim_files. A warning
// for the user, never a block.
import path from 'node:path';
import type { FileConflict } from '../../common/ipc/agents-checks-api';
import type { Write } from './write-history';

const MOST_EACH = 20;

export interface RunningSession {
  sessionId: string;
  title: string;
  /** The absolute paths it claimed; a folder ends with a slash. */
  claims: string[];
  writes: Write[];
}

interface Held {
  file: string;
  how: FileConflict['how'];
}

function heldBy({ claims, writes }: RunningSession): Held[] {
  return [...writes.map(({ file }) => ({ file, how: 'changed' as const })), ...claims.map((file) => ({ file, how: 'claimed' as const }))];
}

/** A claimed folder ends with the separator of its system (squad-store.ts). */
const isFolder = (held: string): boolean => held.endsWith('/') || held.endsWith('\\');

/** Whether two held paths meet: the same file, or a file under a claimed folder. */
function meet(a: string, b: string): boolean {
  return a === b || (isFolder(a) && b.startsWith(a)) || (isFolder(b) && a.startsWith(b));
}

/** What `session` shares with `other`, told from the side of `session`: the file, and what the other did with it. */
function shared(session: RunningSession, other: RunningSession): FileConflict[] {
  const mine = heldBy(session);
  return heldBy(other).flatMap(({ file, how }) => {
    const own = mine.find((one) => meet(one.file, file));
    if (!own) return [];
    const at = own.file.length > file.length ? own.file : file;
    return [{ file: path.basename(at), path: at, by: other.title, how }];
  });
}

export function fileConflicts(running: readonly RunningSession[]): Record<string, FileConflict[]> {
  const found: Record<string, FileConflict[]> = {};
  for (const session of running) {
    const all = running.filter((other) => other.sessionId !== session.sessionId).flatMap((other) => shared(session, other));
    // One line a file and a session, what was changed before what was only claimed.
    const last = all.toReversed();
    const each = [...new Map(last.map((one) => [`${one.path}\0${one.by}`, one])).values()];
    if (each.length) found[session.sessionId] = each.slice(0, MOST_EACH);
  }
  return found;
}
