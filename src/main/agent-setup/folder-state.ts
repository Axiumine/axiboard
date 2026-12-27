// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is kept of a folder's setup against what its files say now: which files
// changed since the user last accepted them and were not told of yet.
import { fingerprint } from './compare';
import type { SetupEntry } from './compare';
import type { FolderSetup } from './read';
import type { SetupFile } from './store';

const NOTHING = fingerprint([]);

/** A file that could not be read, or lies in a folder that could not: what was known of it still holds. */
export const isUnread = (unread: readonly string[], name: string): boolean => unread.some((one) => one === name || (one.endsWith('/') && name.startsWith(one)));

/** Whether the last check found that it says something else than what was accepted. */
export const wasChanged = ({ base, told }: SetupFile): boolean => told !== fingerprint(base);

/** What a folder met for the first time says: accepted as it is, and nothing to tell. */
export function baselineOf(setup: FolderSetup): Map<string, SetupFile> {
  return new Map([...setup.files].map(([name, entries]) => [name, { base: entries, told: fingerprint(entries) }]));
}

/** Keeps the new state of one file; true when that is another one than before. */
function keep(files: Map<string, SetupFile>, name: string, base: SetupEntry[], told: string): boolean {
  // Absent, and accepted as absent: forgotten, so that it is told of when it comes back.
  if (!base.length && told === NOTHING) return files.delete(name);
  const known = files.get(name);
  files.set(name, { base, told });
  return known?.told !== told || known.base !== base;
}

/** The new state of a file the app wrote, given what it said before and says now; null when nothing changes. */
function written({ base, told }: SetupFile, was: string, entries: SetupEntry[]): SetupFile | null {
  const now = fingerprint(entries);
  if (fingerprint(base) === was) return { base: entries, told: now };
  // Told of already: still to be reviewed, but the write itself is no news.
  return told === was ? { base, told: now } : null;
}

/**
 * Takes a write of the app into what is kept of a folder, from what it said before and after: true when that changed.
 * A change from outside that was not told of yet is left to be told, and so is one to a file the app did not write.
 */
export function acceptWrite(files: Map<string, SetupFile>, before: FolderSetup, after: FolderSetup, wrote: (name: string) => boolean): boolean {
  let changed = false;
  const unread = [...before.unread, ...after.unread];
  for (const name of new Set([...before.files.keys(), ...after.files.keys()])) {
    const was = fingerprint(before.files.get(name) ?? []);
    const entries = after.files.get(name) ?? [];
    if (isUnread(unread, name) || was === fingerprint(entries) || !wrote(name)) continue;
    const next = written(files.get(name) ?? { base: [], told: NOTHING }, was, entries);
    if (next && keep(files, name, next.base, next.told)) changed = true;
  }
  return changed;
}

/**
 * Takes what a folder says now into what is kept of it. A file is news when it differs both from the accepted
 * version and from the one the user was last told about.
 */
export function lookAt(files: Map<string, SetupFile>, setup: FolderSetup): { news: string[]; changed: boolean } {
  const news: string[] = [];
  let changed = false;
  for (const name of new Set([...files.keys(), ...setup.files.keys()])) {
    if (isUnread(setup.unread, name)) continue;
    const { base, told } = files.get(name) ?? { base: [], told: NOTHING };
    const now = fingerprint(setup.files.get(name) ?? []);
    if (now !== fingerprint(base) && now !== told) news.push(name);
    if (keep(files, name, base, now)) changed = true;
  }
  return { news, changed };
}
