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
// touches the files on libuv's threads (probeFile, probeStats, probeFiles):
// a prompt waits there, the app goes on, and the window's synchronous code
// runs once the files are reachable.

import fs from 'fs';
import path from 'path';
import { readProjectFileForPhone, saveProjectFile } from './remote-files';

type Failure = { ok: false; error: string; code?: string };

const refused: Failure = { ok: false, error: 'Not a file of the Files tab' };

function realPath(filePath: unknown): string | null {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) return null;
  try { return fs.realpathSync(filePath); } catch { return null; }
}

/** Opens and closes the file on libuv's threads: what macOS asks first is answered there. */
export async function probeFile(filePath: string): Promise<void> {
  const handle = await fs.promises.open(filePath, 'r');
  await handle.close();
}

/** Stats every file on libuv's threads, before code that stats them on the main thread; a missing one is fine. */
export async function probeStats(paths: readonly string[]): Promise<void> {
  await Promise.all(paths.map(filePath => fs.promises.stat(filePath).catch(() => null)));
}

/** Opens every file on libuv's threads, before code that reads them on the main thread; one that fails is fine. */
export async function probeFiles(paths: readonly string[]): Promise<void> {
  await Promise.all(paths.map(filePath => probeFile(filePath).catch(() => null)));
}

function unreachable(err: unknown): Failure {
  const code = (err as NodeJS.ErrnoException | null)?.code;
  if (code === 'EPERM' || code === 'EACCES') {
    return { ok: false, code, error: 'macOS does not let Axiboard open this file: allow it in System Settings › Privacy & Security' };
  }
  if (code === 'ENOENT') return { ok: false, code, error: 'The file does not exist' };
  return { ok: false, error: (err as Error)?.message || String(err) };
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
  /** The file's real path when `paths` hold it; null otherwise. */
  function within(paths: readonly string[], filePath: unknown): string | null {
    const real = realPath(filePath);
    if (!real) return null;
    return paths.some(candidate => realPath(candidate) === real) ? real : null;
  }
  const allowed = (filePath: unknown): string | null => within(listed(), filePath);

  /** The real path once the file can be opened without waiting on the main thread, or why not. */
  async function reachable(filePath: unknown): Promise<{ real: string } | Failure> {
    const real = allowed(filePath);
    if (!real) return refused;
    try {
      await probe(real);
    } catch (err) {
      return unreachable(err);
    }
    return { real };
  }

  return {
    /** Whether a phone may pin this file: only one the opened or agent files already hold. */
    canPin(filePath: unknown): boolean {
      return !!within(pinnable(), filePath);
    },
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
