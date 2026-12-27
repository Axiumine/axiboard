// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether an attached folder is gone from disk, or only out of reach: a folder
// on a disk that is not mounted is not gone.

import fs from 'node:fs';
import path from 'node:path';
import { fieldsOf } from '../../common/unknown-values';
import { isInside } from '../real-path';

/** 'unknown': nothing says whether it is gone. */
export type Presence = 'there' | 'gone' | 'unknown';

/** The places where a system mounts disks, and which disk a folder is on. */
export interface Mounts {
  roots: readonly string[];
  deviceOf: (folder: string) => number;
}

export const SYSTEM_MOUNTS: Mounts = {
  roots: ['/Volumes', '/media', '/run/media', '/mnt'],
  deviceOf: (folder) => fs.statSync(folder).dev,
};

/** What is at the path itself: only ENOENT says that nothing is. */
function lookAt(folder: string): Presence {
  let link: boolean;
  try {
    link = fs.lstatSync(folder).isSymbolicLink();
  } catch (err) {
    return fieldsOf(err)['code'] === 'ENOENT' ? 'gone' : 'unknown';
  }
  // A link to nothing may lead to a disk that is not mounted.
  return !link || fs.existsSync(folder) ? 'there' : 'unknown';
}

function readable(folder: string): boolean {
  try {
    fs.readdirSync(folder);
    return true;
  } catch {
    return false;
  }
}

/**
 * Under a place where disks are mounted, a disk must be seen on the way to the
 * folder: a mount point stays empty, or is removed, when its disk is out, and
 * what is above it can still be read.
 */
function diskSeen(folder: string, { roots, deviceOf }: Mounts): boolean {
  const root = roots.find((one) => isInside(folder, one));
  if (root === undefined) return true;
  const device = (at: string): number | null => {
    try {
      return deviceOf(at);
    } catch {
      return null;
    }
  };
  const outside = device(root);
  for (let at = path.dirname(folder); at !== root && isInside(at, root); at = path.dirname(at)) {
    const inside = device(at);
    if (inside !== null && inside !== outside) return true;
  }
  return false;
}

/**
 * Gone only when nothing is at the path, and its parent can be read or is inside
 * one of the `attached` folders that is there.
 */
export function presenceOf(folder: string, attached: readonly string[], mounts: Mounts = SYSTEM_MOUNTS): Presence {
  const seen = lookAt(folder);
  if (seen !== 'gone') return seen;
  const parent = path.dirname(folder);
  const told = readable(parent) || attached.some((other) => isInside(parent, other) && lookAt(other) === 'there');
  return told && diskSeen(folder, mounts) ? 'gone' : 'unknown';
}
