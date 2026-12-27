// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A lock between processes. Whoever wants it makes a file of its own in the lock's folder, named after its process,
// and then looks for the others: with another living one there, it takes its own away. No file is ever reused, so a
// dead owner's file can be deleted by anyone, and two can never both believe they hold the lock.

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { codeOf } from '../../../common/unknown-values';
import { QueueError } from '../engine';

const BEAT_MS = 10_000;
/** A process id can be taken again by another program: a file that is not touched for this long has no owner. */
const STALE_MS = 5 * 60_000;
const WAIT_MS = 30_000;

export interface Lock {
  release: () => void;
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return codeOf(err) === 'EPERM';
  }
}

/** Whether the file of an owner still counts; one that does not is deleted. */
function counts(file: string): boolean {
  try {
    if (alive(Number.parseInt(path.basename(file), 10)) && Date.now() - fs.statSync(file).mtimeMs < STALE_MS) return true;
    fs.unlinkSync(file);
  } catch {
    // Released, or deleted by someone else, meanwhile.
  }
  return false;
}

/** Whether someone holds the lock of this folder, besides the file named `own`. */
function isLocked(folder: string, own = ''): boolean {
  if (!fs.existsSync(folder)) return false;
  return fs.readdirSync(folder).filter((name) => name !== own && counts(path.join(folder, name))).length > 0;
}

/** The lock, or null when another has it. */
function tryLock(folder: string, beatMs = BEAT_MS): Lock | null {
  fs.mkdirSync(folder, { recursive: true });
  const name = `${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  const file = path.join(folder, name);
  fs.writeFileSync(file, '', { flag: 'wx' });
  if (isLocked(folder, name)) {
    fs.rmSync(file, { force: true });
    return null;
  }
  const beat = setInterval(() => {
    const now = new Date();
    try {
      fs.utimesSync(file, now, now);
    } catch {
      /* the folder went */
    }
  }, beatMs);
  beat.unref();
  return {
    release() {
      clearInterval(beat);
      fs.rmSync(file, { force: true });
    },
  };
}

const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** The lock, waiting for whoever has it. */
async function lock(folder: string, waitMs = WAIT_MS): Promise<Lock> {
  const until = Date.now() + waitMs;
  for (;;) {
    const held = tryLock(folder);
    if (held) return held;
    if (Date.now() >= until) throw new QueueError('busy', 'The queue of this repository is locked by another operation.');
    // At random: two who met must not meet again at every try.
    await pause(5 + crypto.randomInt(20));
  }
}

export { isLocked, lock, tryLock };
