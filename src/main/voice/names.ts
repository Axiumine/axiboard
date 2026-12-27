// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether a name that was said is the name of a thing. Never by letters in some
// order, as the command palette does while its user watches the list
// (shared/src/palette-match.ts): here one that is found is gone to at once.

import { afterName } from '../speech/wake';
import { plain } from './words';

/** 'same': it is called just that. 'part': all that was said is in its name, in whole words. 'near': one word begins alike, to ask about. */
export type Likeness = 'same' | 'part' | 'near';

/** Where the words of a file's name part: "voiceControl" is said as two. */
const HUMPS = /(\p{Ll})(?=\p{Lu})/gu;
const APP = 'axiboard';
/** As short as this a beginning is anyone's. */
const LEAST = 3;

const wordsOf = (name: string): string[] => plain(name.replace(HUMPS, '$1 ')).split(' ').filter(Boolean);

/** The app's own name in a project's, wherever it is there, which no engine writes as it is ("A Seaboard", "Sito Assi Board"). */
function hasAppName(asked: readonly string[], called: readonly string[]): boolean {
  const at = called.indexOf(APP);
  if (at < 0 || called.slice(0, at).some((word, index) => asked[index] !== word)) return false;
  const rest = afterName(asked.slice(at).join(' '));
  return rest !== null && plain(rest) === called.slice(at + 1).join(' ');
}

function isAlike(one: string, other: string): boolean {
  const least = Math.max(LEAST, Math.ceil(Math.max(one.length, other.length) / 2));
  return one.length >= least && one.slice(0, least) === other.slice(0, least);
}

/** The dot of a file's name, said aloud. */
const DOT = new Set(['punto', 'dot', 'point']);
/** The name of a file without it: "index punto ts". */
export const withoutDots = (said: string): string =>
  said
    .split(' ')
    .filter((word) => !DOT.has(word))
    .join(' ');

/** How a thing's name answers what was said, in plain words; null when it does not. */
export function likeness(said: string, name: string): Likeness | null {
  const [asked, called] = [said.split(' ').filter(Boolean), wordsOf(name)];
  if (!asked.length || !called.length) return null;
  if (asked.join('') === called.join('') || hasAppName(asked, called)) return 'same';
  if (asked.every((word) => called.includes(word))) return 'part';
  return asked.some((word) => called.some((other) => isAlike(word, other))) ? 'near' : null;
}
