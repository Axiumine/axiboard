// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What tells the lines of a comment from others like them. A place is taken for certain by its numbers, where the
// version they count in is the same (the diff names both by their blobs), and else by what stands around it: what
// encloses it, the lines above and below, and how far down the old version it is. Where that does not tell, it is none:
// a comment never goes to a line it was not written for.
//
// Shared with the desktop app and Axiboard Server: no DOM, no Node.
import type { DiffComment, LineRange } from './diff-comments';
import type { ParsedDiff } from './git-diff-model';
import { present } from './present';

type Line = ParsedDiff['hunks'][number]['lines'][number];

/** The lines kept above and below a comment, at most. */
const REACH = 12;
/** The lines of one side that are enough where nothing else is alike: as many as a diff shows around a change. */
const NEAR = 3;
const CLIP = 200;

/** What stands around a place. */
interface Marks {
  /** How many lines of the old version stand before it. */
  at: number;
  /** The lines of the new version above and below it, the nearest first. */
  up: string[];
  down: string[];
  /** The lines that hold it, less indented than it, from the nearest out. */
  within: string[];
  /** A line of it is an added one. */
  hasAdded: boolean;
}

/** What a comment keeps of where it was written. */
interface Proof extends Marks {
  /** The blobs of the two versions of its diff; '' where the diff does not say. */
  base: string;
  file: string;
  /** No other place like it stood as far down the old version, and none had the same lines around it. */
  isAtAlone: boolean;
  isSole: boolean;
}

/** The indexes in the diff of the first and the last line of a place. */
interface Ends {
  first: number;
  last: number;
}

/** A place with the lines of a comment. */
type Found = Ends & Pick<DiffComment, 'old' | 'new'>;

/** The comment asked about: its numbers, how many places were like it, and what it kept. */
type Proved = Pick<DiffComment, 'old' | 'new' | 'code'> & { nth?: readonly [which: number, of: number]; proof: Proof };

/** `isCertain`: by the numbers of a version that is the same. */
interface Proven<P> {
  place: P;
  isCertain: boolean;
}

const isNew = (line: Line): boolean => line.kind !== 'remove';
const clip = (text: string): string => text.slice(0, CLIP);
const indentOf = (text: string): number => text.length - text.trimStart().length;

const around = (lines: readonly Line[]): string[] =>
  lines
    .filter(isNew)
    .slice(0, REACH)
    .map((line) => clip(line.text));

/** `above`: the nearest first; `section`: what git says the hunk is in, for what it does not show. */
function withinOf(chosen: readonly Line[], above: readonly Line[], section: string): string[] {
  const depths = chosen.filter((line) => line.text.trim()).map((line) => indentOf(line.text));
  let level = depths.length ? Math.min(...depths) : 0;
  const found: string[] = [];
  for (const { text } of above.filter(isNew)) {
    if (level && text.trim() && indentOf(text) < level) {
      found.push(clip(text.trim()));
      level = indentOf(text);
    }
  }
  return level && section ? [...found, section] : found;
}

function marksAt(parsed: ParsedDiff, { first, last }: Ends): Marks {
  const hunk = present(
    parsed.hunks.find((one) => one.lines.some((line) => line.index === first)),
    'hunk of the place',
  );
  const lines = hunk.lines.filter((line) => line.kind !== 'eof');
  const from = lines.findIndex((line) => line.index === first);
  const to = lines.findIndex((line) => line.index === last);
  const chosen = lines.slice(from, to + 1);
  const above = lines.slice(0, from).reverse();
  // A hunk with no old line says after which one it stands.
  const before = hunk.oldCount ? hunk.oldStart - 1 : hunk.oldStart;
  return {
    at: before + above.filter((line) => line.kind !== 'add').length,
    up: around(above),
    down: around(lines.slice(to + 1)),
    within: withinOf(chosen, above, hunk.section),
    hasAdded: chosen.some((line) => line.kind === 'add'),
  };
}

/** The blobs of a diff, as its line "index <old>..<new>" names them. */
function blobsOf(parsed: ParsedDiff): Pick<Proof, 'base' | 'file'> {
  const line = parsed.header.map((at) => present(parsed.lines[at], 'header line')).find((one) => one.startsWith('index ')) ?? '';
  const [base = '', file = ''] = (line.split(' ')[1] ?? '').split('..');
  return { base, file };
}

/** Git shortens a blob as far as its repository needs, which grows. */
const isSameBlob = (one: string, other: string): boolean => one !== '' && other !== '' && (one.startsWith(other) || other.startsWith(one));

const isSameRange = (one: LineRange | null, other: LineRange | null): boolean => String(one) === String(other);

/** All of `want` is the start of `have`. */
const startsWith = (have: readonly string[], want: readonly string[]): boolean => want.every((one, i) => have[i] === one);

const isWhole = (kept: Marks, found: Marks): boolean => startsWith(found.up, kept.up) && startsWith(found.down, kept.down);

/** Git cuts the name of what a hunk is in at 80 bytes: only one near that long stands for a longer line. */
const CUT = 60;

/** One that is not known says nothing. */
function isSameHead(kept: string, found = kept): boolean {
  const isLess = kept.length < found.length;
  const less = isLess ? kept : found;
  const more = isLess ? found : kept;
  return less === more || (less.length >= CUT && more.startsWith(less));
}

const isWithin = (kept: Marks, found: Marks): boolean => kept.within.every((one, i) => isSameHead(one, found.within[i]));

/** One of its two sides is there as it was: lines added or changed on the other are not in the way. */
function isNear(kept: Marks, found: Marks): boolean {
  const side = (want: readonly string[], have: readonly string[]): boolean => want.length > 0 && startsWith(have, want.slice(0, NEAR));
  return kept.up.length + kept.down.length === 0 || side(kept.up, found.up) || side(kept.down, found.down);
}

/** What the comment on `own` keeps, among the places `alike`. */
function proofOf(parsed: ParsedDiff, own: Ends, alike: readonly Ends[]): Proof {
  const mine = marksAt(parsed, own);
  const others = alike.filter((one) => one.first !== own.first).map((one) => marksAt(parsed, one));
  return {
    ...blobsOf(parsed),
    ...mine,
    isAtAlone: others.every((one) => one.at !== mine.at),
    isSole: others.every((one) => !isWithin(mine, one) || !isWhole(mine, one)),
  };
}

function only<P>(found: readonly P[], isCertain: boolean): Proven<P> | null {
  const [place] = found;
  return place && found.length === 1 ? { place, isCertain } : null;
}

/**
 * The old version of the diff is the file the comment was written on: what it was on stands there at its numbers, and a
 * line it saw taken away is not in it any more. A line added since is another one, however alike.
 */
function inWritten<P extends Found>({ new: now, code }: Proved, alike: readonly P[]): Proven<P> | null {
  const isGone = now === null || code.split('\n').some((line) => line.startsWith('-'));
  return only(isGone ? [] : alike.filter((one) => isSameRange(one.old, now)), true);
}

/** By the numbers, where a version they count in is the same; undefined where none tells. */
function byNumbers<P extends Found>(comment: Proved, parsed: ParsedDiff, alike: readonly P[]): Proven<P> | null | undefined {
  const { old, new: now, proof } = comment;
  const blobs = blobsOf(parsed);
  const isBase = isSameBlob(blobs.base, proof.base);
  if (isBase && !proof.hasAdded)
    return only(
      alike.filter((one) => isSameRange(one.old, old)),
      true,
    );
  if (isSameBlob(blobs.base, proof.file)) return inWritten(comment, alike);
  if (now === null || !isSameBlob(blobs.file, proof.file)) return undefined;
  return only(
    alike.filter((one) => isSameRange(one.new, now) && (!isBase || isSameRange(one.old, old))),
    true,
  );
}

/** By what stands around them. */
function byAround<P extends Found>({ nth, proof }: Proved, parsed: ParsedDiff, alike: readonly P[]): Proven<P> | null {
  const isBase = isSameBlob(blobsOf(parsed).base, proof.base);
  const pool = alike.map((place) => ({ place, marks: marksAt(parsed, place) })).filter(({ marks }) => isWithin(proof, marks) && isNear(proof, marks) && (!isBase || marks.at === proof.at));
  // How far down the same old version it is pins it; in another one, only that it never had a twin.
  const isPinned = isBase ? proof.isAtAlone : (nth?.[1] ?? 1) === 1;
  const found = isPinned && pool.length === 1 ? pool : pool.filter(({ marks }) => isWhole(proof, marks));
  if (found !== pool && !proof.isSole) return null;
  return only(
    found.map((one) => one.place),
    false,
  );
}

/** The place of `alike` that is the comment's; `onlyCertain`: by its numbers alone. */
function provenAmong<P extends Found>(comment: Proved, parsed: ParsedDiff, alike: readonly P[], onlyCertain: boolean): Proven<P> | null {
  const told = byNumbers(comment, parsed, alike);
  if (told !== undefined) return told;
  return onlyCertain ? null : byAround(comment, parsed, alike);
}

export type { Proof, Proved, Proven };

export { proofOf, provenAmong };
