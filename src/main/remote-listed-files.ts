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
// are resolved off the main thread too, with a time limit (file-lookup.ts): a
// listed file that does not answer is told as that, never as one not listed.

import fs from 'fs';
import path from 'path';
import { codeOf, fieldsOf } from '../common/unknown-values';
import { readProjectFileForPhone, saveProjectFile } from './remote-files';
import { fileLookup, inTurns, missed } from './file-lookup';

type Failure = { ok: false; error: string; code?: string };

const refused: Failure = { ok: false, error: 'Not a file of the Files tab' };
const notPinnable = 'Only a file of the Files tab can be pinned';

type Resolved = { real: string } | Failure;

/** The file's real path, or why there is none: none to be had, or it does not answer now. */
async function realPath(filePath: unknown): Promise<Resolved> {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) return refused;
  try {
    return { real: await fileLookup.run(filePath, () => fs.promises.realpath(filePath), { key: `real:${filePath}` }) };
  } catch (err) {
    return missed(err).unreachable ? { ok: false, code: 'ETIMEDOUT', error: 'The file cannot be reached now: try again' } : refused;
  }
}

/** Opens and closes the file on libuv's threads: what macOS asks first is answered there. */
export async function probeFile(filePath: string): Promise<void> {
  const handle = await fs.promises.open(filePath, 'r');
  await handle.close();
}

function unreachable(err: unknown): Failure {
  const code = codeOf(err);
  if (code === 'EPERM' || code === 'EACCES') {
    return { ok: false, code, error: 'macOS does not let Axiboard open this file: allow it in System Settings › Privacy & Security' };
  }
  if (code === 'ENOENT') return { ok: false, code, error: 'The file does not exist' };
  return { ok: false, error: String(fieldsOf(err).message || err) };
}

/** The file's real path when `paths` hold it; else why not. That a path does not answer is told only of one listed as asked. */
async function within(paths: readonly string[], filePath: unknown): Promise<Resolved> {
  const found = await realPath(filePath);
  // Listed as asked: the other files are not resolved, so one that does not answer is not waited for.
  if (paths.some(listedPath => listedPath === filePath)) return found;
  if (!('real' in found)) return refused;
  const listed = await Promise.all(paths.map(realPath));
  return listed.some(other => 'real' in other && other.real === found.real) ? found : refused;
}

/**
 * The changes to the lists a phone asks for, made in the order asked, after
 * the check a pin needs (`pinning`, the file to pin). A change's own answer,
 * which is slower, is not waited for by the next one.
 */
function changesInTurn(pinRefusal: (filePath: string) => Promise<string | null>) {
  const turn = inTurns();
  return async (pinning: string | null, apply: () => unknown): Promise<unknown> => {
    const made = await turn(async () => {
      const error = pinning === null ? null : await pinRefusal(pinning);
      if (error !== null) return { answer: { error } };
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
  /** Whether a phone may pin this file: only one the opened or agent files already hold. */
  const canPin = async (filePath: unknown): Promise<boolean> => 'real' in await within(pinnable(), filePath);
  const pinRefusal = async (filePath: string): Promise<string | null> => {
    const found = await within(pinnable(), filePath);
    if ('real' in found) return null;
    return found.code === 'ETIMEDOUT' ? found.error : notPinnable;
  };

  /** The real path once the file can be opened without waiting on the main thread, or why not. */
  async function reachable(filePath: unknown): Promise<Resolved> {
    const found = await within(listed(), filePath);
    if (!('real' in found)) return found;
    try {
      await probe(found.real);
    } catch (err) {
      return unreachable(err);
    }
    return found;
  }

  return {
    canPin,
    change: changesInTurn(pinRefusal),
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
