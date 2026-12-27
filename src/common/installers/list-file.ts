// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A list of installers as a file: { version, installers: [{ url, description,
// category }] }. default-installers.json is one, and so are the files Settings
// exports and imports: an exported entry can go into a pull request as it is.
import { checkInstaller, urlKey } from './model';
import type { InstallerFields } from './model';

const VERSION = 1;

export type ReadInstallers = { ok: true; fields: InstallerFields[]; duplicates: number; invalid: number } | { ok: false; error: string };

export function installersFile(installers: readonly InstallerFields[]): string {
  const entries = installers.map(({ url, description, category }) => ({ url, description, category }));
  return `${JSON.stringify({ version: VERSION, installers: entries }, null, 2)}\n`;
}

const isList = (value: unknown): value is unknown[] => Array.isArray(value);

/** The entries in a file's text, or null when it is no list of installers. */
function entriesIn(text: string): unknown[] | null {
  let file: { version?: unknown; installers?: unknown } | null;
  try {
    file = JSON.parse(text) as typeof file;
  } catch {
    return null;
  }
  return file?.version === VERSION && isList(file.installers) ? file.installers : null;
}

/** What a file adds to the list: its right entries whose link is not there yet, and how many it left out. */
export function readInstallersFile(text: string, existing: readonly InstallerFields[]): ReadInstallers {
  const entries = entriesIn(text);
  if (!entries) return { ok: false, error: 'This file is not a list of installers.' };
  const known = new Set(existing.map(({ url }) => urlKey(url)));
  const read = { ok: true as const, fields: [] as InstallerFields[], duplicates: 0, invalid: 0 };
  for (const entry of entries) {
    const checked = checkInstaller(entry);
    if (!checked.ok) {
      read.invalid += 1;
      continue;
    }
    const key = urlKey(checked.fields.url);
    if (known.has(key)) {
      read.duplicates += 1;
      continue;
    }
    known.add(key);
    read.fields.push(checked.fields);
  }
  return read;
}
