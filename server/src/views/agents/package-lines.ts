// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A list of lines under a title, as an export or an import says what it found; nothing when there is none. And the names
// of what a yes of theirs writes.
import type { Line } from '../../ui/styled-lines';
import type { Readable } from './read-page';

export function titled(title: string, lines: readonly string[], tone: 'warning' | 'muted'): Line[] {
  return lines.length ? [{ text: title, tone, strong: true }, ...lines.map((text) => ({ text: `  ${text}`, tone }))] : [];
}

type PackageFiles = readonly { readonly path: string; readonly text: string }[];

/** The names of the files of a package, under "Files". */
export const fileLines = (files: PackageFiles): Line[] =>
  titled(
    'Files',
    files.map(({ path }) => path),
    'muted',
  );

/** Each file of a package, to read whole. */
export const readableFiles = (files: PackageFiles): Readable[] => files.map(({ path, text }) => ({ id: path, title: path, read: () => text }));

const NAMED = 12;

/** The names for the dialog of a yes, which must fit a small screen: the page behind it has them all. */
export const namesOf = (names: readonly string[]): string => (names.length > NAMED ? `${names.slice(0, NAMED).join(', ')} and ${names.length - NAMED} more` : names.join(', '));
