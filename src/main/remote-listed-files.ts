// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files of the sidebar's Files tab, for a paired phone to read and save:
// the opened and pinned files and the agent files, wherever they are. Only
// the files the lists hold: a file next to one of them stays out of reach
// (the folder is not opened to the phone, as a project's is).
//
// Those files can be in folders macOS guards (Downloads, Documents, Desktop…):
// the first time an app opens one there, macOS asks the user, and an open made
// on the main thread waits for the answer with the whole app frozen, while
// the person is at the phone, not at the computer. So a phone's request first
// opens the file on libuv's threads (probeFile): a prompt waits there, the app
// goes on, and the synchronous code runs once the file is reachable. The paths
// are resolved off the main thread too, with a time limit (file-lookup.ts).

import fs from 'fs';
import path from 'path';
import { readProjectFileForPhone, saveProjectFile } from './remote-files';
import { fileLookup, inTurns } from './file-lookup';

type Failure = { ok: false; error: string; code?: string };

const refused: Failure = { ok: false, error: 'Not a file of the Files tab' };

/** The file's real path; null when there is none, or when it does not answer. */
async function realPath(filePath: unknown): Promise<string | null> {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) return null;
  return fileLookup.run(filePath, () => fs.promises.realpath(filePath), { key: `real:${filePath}` }).catch(() => null);
}

/** Opens and closes the file on libuv's threads: what macOS asks first is answered there. */
export async function probeFile(filePath: string): Promise<void> {
  const handle = await fs.promises.open(filePath, 'r');
  await handle.close();
}

function unreachable(err: unknown): Failure {
  const code = (err as NodeJS.ErrnoException | null)?.code;
  if (code === 'EPERM' || code === 'EACCES') {
    return { ok: false, code, error: 'macOS does not let Axiboard open this file: allow it in System Settings › Privacy & Security' };
  }
  if (code === 'ENOENT') return { ok: false, code, error: 'The file does not exist' };
  return { ok: false, error: (err as Error)?.message || String(err) };
}

/** The file's real path when `paths` hold it; null otherwise. */
async function within(paths: readonly string[], filePath: unknown): Promise<string | null> {
  const real = await realPath(filePath);
  if (!real) return null;
  // Listed as asked: the other files are not resolved, so one that does not answer is not waited for.
  if (paths.some(listedPath => listedPath === filePath)) return real;
  return (await Promise.all(paths.map(realPath))).includes(real) ? real : null;
}

/**
 * The changes to the lists a phone asks for, made in the order asked, after
 * the check a pin needs (`pinning`, the file to pin). A change's own answer,
 * which is slower, is not waited for by the next one.
 */
function changesInTurn(canPin: (filePath: string) => Promise<boolean>) {
  const turn = inTurns();
  return async (pinning: string | null, apply: () => unknown): Promise<unknown> => {
    const made = await turn(async () => {
      if (pinning !== null && !(await canPin(pinning))) return { answer: { error: 'Only a file of the Files tab can be pinned' } };
      return { answer: apply() };
    });
    return made.answer;
  };
}

/**
 * `listed` gives the paths of the tab's lists as they are now; `pinnable` those
 * a phone may pin (the opened and agent files: pinning must not add a file of
 * the phone's choosing to the lists, which would open it to reading).
 */
export function createListedFiles({ listed, pinnable = () => [], probe = probeFile }: {
  listed: () => readonly string[];
  pinnable?: () => readonly string[];
  probe?: (filePath: string) => Promise<void>;
}) {
  const allowed = (filePath: unknown): Promise<string | null> => within(listed(), filePath);
  /** Whether a phone may pin this file: only one the opened or agent files already hold. */
  const canPin = async (filePath: unknown): Promise<boolean> => !!(await within(pinnable(), filePath));

  /** The real path once the file can be opened without waiting on the main thread, or why not. */
  async function reachable(filePath: unknown): Promise<{ real: string } | Failure> {
    const real = await allowed(filePath);
    if (!real) return refused;
    try {
      await probe(real);
    } catch (err) {
      return unreachable(err);
    }
    return { real };
  }

  return {
    canPin,
    change: changesInTurn(canPin),
    async read(filePath: unknown): Promise<ReturnType<typeof readProjectFileForPhone>> {
      const found = await reachable(filePath);
      if (!('real' in found)) return found;
      return readProjectFileForPhone(path.dirname(found.real), path.basename(found.real));
    },
    async save(filePath: unknown, content: unknown, expectedVersion?: unknown): Promise<ReturnType<typeof saveProjectFile>> {
      const found = await reachable(filePath);
      if (!('real' in found)) return found;
      return saveProjectFile(path.dirname(found.real), path.basename(found.real), content, expectedVersion);
    },
  };
}
