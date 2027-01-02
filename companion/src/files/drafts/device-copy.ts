// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Directory, File, Paths } from 'expo-file-system';

// The unsaved text of a file while the computer does not have it: written here first, in the app's own folder, and
// gone as soon as the computer has kept it. A connection that drops, or the app that the system ends, loses nothing.

export type DeviceCopy = {
  key: string;
  /** Null when the unsaved text was given up with no computer to tell: its draft goes when it is reached again. */
  content: string | null;
  /** The file's text the edits began from. */
  base: string;
  /** The computer's draft this one goes on from, null for none. */
  seen: string | null;
};

const FOLDER = 'unsaved';

function hash(text: string, seed: number): string {
  let value = seed;
  for (let i = 0; i < text.length; i++) value = (Math.imul(value, 33) ^ text.charCodeAt(i)) >>> 0;
  return value.toString(16).padStart(8, '0');
}

/** A name of its own for each file, which says nothing of it. */
const fileOf = (key: string): File => new File(Paths.document, FOLDER, `${hash(key, 5381)}${hash(key, 52711)}.json`);

function parse(text: string): DeviceCopy | null {
  const value = JSON.parse(text) as Partial<DeviceCopy> | null;
  if (typeof value?.key !== 'string' || typeof value.base !== 'string') return null;
  return { key: value.key, content: typeof value.content === 'string' ? value.content : null, base: value.base, seen: typeof value.seen === 'string' ? value.seen : null };
}

export function readCopy(key: string): DeviceCopy | null {
  try {
    const file = fileOf(key);
    const copy = file.exists ? parse(file.textSync()) : null;
    return copy?.key === key ? copy : null;
  } catch {
    return null;
  }
}

/** Every copy this device keeps. */
export function listCopies(): DeviceCopy[] {
  try {
    const folder = new Directory(Paths.document, FOLDER);
    if (!folder.exists) return [];
    return folder.list().flatMap((entry) => {
      try {
        const copy = entry instanceof File ? parse(entry.textSync()) : null;
        return copy ? [copy] : [];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
}

/** Whether it could be written. */
export async function writeCopy(copy: DeviceCopy): Promise<boolean> {
  try {
    const folder = new Directory(Paths.document, FOLDER);
    if (!folder.exists) folder.create({ intermediates: true });
    const file = fileOf(copy.key);
    if (!file.exists) file.create();
    await file.write(JSON.stringify(copy));
    return true;
  } catch {
    return false;
  }
}

export function dropCopy(key: string): void {
  try {
    const file = fileOf(key);
    if (file.exists) file.delete();
  } catch {
    // One that stays is compared with the computer's draft the next time the file is opened.
  }
}
