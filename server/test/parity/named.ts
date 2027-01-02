// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which channels of the desktop app and methods of a phone the terminal interface names (parity.test.ts).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const QUOTED = /'([a-z][a-z0-9-]*)'/g;
/** A name where it is what a call asks for. */
const CALLED = /\b(?:request|computer|act|ask)\([^'")]*'([a-z][a-z0-9-]*)'/g;
/** Names that are words of the interface too, as the label of a key: they count only where they are called. */
const WORDS: ReadonlySet<string> = new Set(['search']);

const isComment = (line: string): boolean => ['//', '/*', '*'].some((mark) => line.trimStart().startsWith(mark));

/** The door's own lists (link/*-methods.ts, engine/voice-doors.ts): to open a channel there is not yet to have it. */
const isDoor = (file: string): boolean => (file.startsWith('link') && file.endsWith('methods.ts')) || file.endsWith('voice-doors.ts');

const firstGroups = (code: string, pattern: RegExp): string[] => [...code.matchAll(pattern)].map((match) => match[1] ?? '');

export function namedInText(source: string, names: ReadonlySet<string>): string[] {
  const code = source
    .split('\n')
    .filter((line) => !isComment(line))
    .join('\n');
  const quoted = firstGroups(code, QUOTED).filter((name) => !WORDS.has(name));
  const called = firstGroups(code, CALLED).filter((name) => WORDS.has(name));
  return [...quoted, ...called].filter((name) => names.has(name));
}

export function namedIn(folder: string, names: ReadonlySet<string>): Set<string> {
  const files = readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((file) => /\.tsx?$/.test(file) && !isDoor(file));
  return new Set(files.flatMap((file) => namedInText(readFileSync(join(folder, file), 'utf8'), names)));
}
