// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where a comment on a diff is. A comment keeps the lines it is on and the two beside them; when the diff changes it is
// looked for again by those: a place with the same lines and at least one of the two beside them, as a lone "}" is
// everywhere. Code repeats itself, so among such places it is the one that is proved to be it (diff-comment-proof.ts):
// the wrong function is worse than none. One kept before there was proof is where there is one such place and never
// was another. One that is in no place stays with the lines it kept, and is out of date.
//
// Shared with the desktop app and Axiboard Server: no DOM, no Node.
import { proofOf, provenAmong, type Proof, type Proved, type Proven } from './diff-comment-proof';
import { clipCode, clipLine, type DiffComment, type LineRange } from './diff-comments';
import type { ParsedDiff } from './git-diff-model';
import { present } from './present';

type Line = ParsedDiff['hunks'][number]['lines'][number];
type CommentSide = DiffComment['where'];

/** The lines of a comment, as they were when it was written. */
interface Anchor extends Pick<DiffComment, 'old' | 'new' | 'code' | 'more'> {
  /** The lines beside them, without their sign; null at the end of a hunk. */
  before: string | null;
  after: string | null;
  /** Which one it was of the places that are alike in the diff, from 0, and how many they were. None in a comment kept by a version that did not count them. */
  nth?: readonly [which: number, of: number];
  /** How many more there were on the other side of the file. None in a comment written before that side was read, which never goes there. */
  beyond?: number;
  /** What tells it from those alike. None in a comment kept by a version that had none. */
  proof?: Proof;
}

/** Where a comment is in a diff: the indexes of its first and last line there, and their numbers. */
interface Place extends Pick<DiffComment, 'old' | 'new'> {
  first: number;
  last: number;
}

const SIGNS: Record<Line['kind'], string> = { add: '+', remove: '-', context: ' ', eof: '' };

/** The lines of a hunk that can have a comment: all but the notes about the end of the file. */
const linesOf = (hunk: ParsedDiff['hunks'][number]): Line[] => hunk.lines.filter((line) => line.kind !== 'eof');

/** The hunk a line is in, -1 for none. */
const hunkOf = (parsed: ParsedDiff, index: number): number => parsed.hunks.findIndex((hunk) => linesOf(hunk).some((line) => line.index === index));

function rangeOf(numbers: (number | null)[]): LineRange | null {
  const found = numbers.filter((one) => one !== null);
  return found.length ? [Math.min(...found), Math.max(...found)] : null;
}

const numbersOf = (lines: Line[]): Pick<DiffComment, 'old' | 'new'> => ({ old: rangeOf(lines.map((line) => line.oldLine)), new: rangeOf(lines.map((line) => line.newLine)) });

/** The lines beside a place, null at the end of the hunk. */
const besideOf = (lines: Line[], from: number, to: number): Pick<Anchor, 'before' | 'after'> => ({ before: lines[from - 1]?.text ?? null, after: lines[to + 1]?.text ?? null });

interface Span {
  first: number;
  last: number;
  /** How many lines it has, those between the two included. */
  count: number;
}

/** From the first to the last of these lines; null when there is none, or they are not of one hunk. */
function spanOf(parsed: ParsedDiff, indexes: readonly number[]): Span | null {
  const [first, last] = [Math.min(...indexes), Math.max(...indexes)];
  const hunk = parsed.hunks[hunkOf(parsed, first)];
  if (!hunk || hunkOf(parsed, last) !== parsed.hunks.indexOf(hunk)) return null;
  return { first, last, count: linesOf(hunk).filter((line) => line.index >= first && line.index <= last).length };
}

/** The comment on the lines between two of them, both included; null when they are not of one hunk. */
function anchorAt(parsed: ParsedDiff, one: number, other: number): Anchor | null {
  const hunk = parsed.hunks[hunkOf(parsed, one)];
  if (!hunk) return null;
  const lines = linesOf(hunk);
  const at = (index: number): number => lines.findIndex((line) => line.index === index);
  const [from = -1, to = -1] = [at(one), at(other)].sort((a, b) => a - b);
  if (from < 0) return null;
  const chosen = lines.slice(from, to + 1);
  const anchor = { ...numbersOf(chosen), ...clipCode(chosen.map((line) => SIGNS[line.kind] + line.text)), ...besideOf(lines, from, to) };
  const alike = placesLike(anchor, parsed);
  const own = { first: present(chosen[0], 'first line').index, last: present(chosen.at(-1), 'last line').index };
  return { ...anchor, nth: [alike.findIndex((place) => place.first === own.first), alike.length], proof: proofOf(parsed, own, alike) };
}

/** The same text, both taken away or both there: an added line that was staged is context, or added again. */
function isSame(line: Line, kept: string): boolean {
  return (line.kind === 'remove') === kept.startsWith('-') && clipLine(SIGNS[line.kind] + line.text).slice(1) === kept.slice(1);
}

function isBeside(kept: Anchor, now: Pick<Anchor, 'before' | 'after'>): boolean {
  if (kept.before === null && kept.after === null) return now.before === null && now.after === null;
  return (kept.before !== null && kept.before === now.before) || (kept.after !== null && kept.after === now.after);
}

/** The first of its lines, by its number now, or before when it was taken away. */
const startOf = ({ old, new: now }: Pick<DiffComment, 'old' | 'new'>): number => present(now ?? old, 'numbers of the lines')[0];

/** Every place of a diff with the lines of a comment, in order. */
function placesLike(anchor: Anchor, parsed: ParsedDiff): Place[] {
  const kept = anchor.code.split('\n');
  const span = kept.length + anchor.more;
  const found: Place[] = [];
  for (const hunk of parsed.hunks) {
    const lines = linesOf(hunk);
    const isAt = (from: number): boolean => kept.every((text, i) => lines.slice(from + i, from + i + 1).some((one) => isSame(one, text)));
    for (let from = 0; from + span <= lines.length; from++) {
      if (!isAt(from) || !isBeside(anchor, besideOf(lines, from, from + span - 1))) continue;
      const chosen = lines.slice(from, from + span);
      found.push({ ...numbersOf(chosen), first: present(chosen[0], 'first line').index, last: present(chosen.at(-1), 'last line').index });
    }
  }
  return found;
}

/** Of places alike, the one of a comment that has no proof: the only one, when it never had a twin. */
function byCount([which, of]: readonly [number, number], alike: readonly Place[]): Place | null {
  return of === 1 && alike.length === 1 ? (alike[which] ?? null) : null;
}

/** Where the lines of a comment are in a diff now; null when they are not in it, or it cannot be told which of those alike they are. */
function place(anchor: Anchor, parsed: ParsedDiff): Place | null {
  const alike = placesLike(anchor, parsed);
  const { proof } = anchor;
  if (!proof) return byCount(anchor.nth ?? [0, 1], alike);
  return provenAmong({ ...anchor, proof }, parsed, alike, false)?.place ?? null;
}

/** The diffs of a file by side: null when that side has no change, undefined while it is being read. */
type SideDiffs = Record<CommentSide, ParsedDiff | null | undefined>;

/**
 * Where the lines of a comment go when they are staged, or not any more. The diff of a branch is another thing, with
 * other numbers and lines that are in both: a comment never goes from it or to it.
 */
const OTHER: Record<CommentSide, CommentSide | null> = { unstaged: 'staged', staged: 'unstaged', branch: null };

/** The numbers of a place in what is staged, which both sides of a file have: the one before its changes, the other after. */
const stagedLines = (side: CommentSide, { old, new: now }: Place): string => String(side === 'staged' ? now : old);

/** The places like those of a comment on its own side, and those that are only on the other one; undefined while one is being read. */
function bothSides(comment: Anchor & Pick<DiffComment, 'where'>, diffs: SideDiffs): { own: Place[]; others: Place[] } | undefined {
  const { where } = comment;
  const other = OTHER[where];
  const [here, there] = [diffs[where], other && diffs[other]];
  if (here === undefined || there === undefined) return undefined;
  const own = here ? placesLike(comment, here) : [];
  // A line that is staged is in the other diff too, near one that is not: it is one place.
  const known = new Set(own.map((one) => stagedLines(where, one)));
  const others = other && there ? placesLike(comment, there).filter((one) => !known.has(stagedLines(other, one))) : [];
  return { own, others };
}

/** What a comment keeps of the other side of its file when it is written; undefined while that is being read. */
const beyondOf = (comment: Anchor & Pick<DiffComment, 'where'>, diffs: SideDiffs): number | undefined => bothSides(comment, diffs)?.others.length;

type Commented = Anchor & Pick<DiffComment, 'where'>;
type Placed = Place & { side: CommentSide };

/** One with no proof stays on its side while there is nothing like it but itself, and goes to the other only when there was nothing there. */
function placeByCount(comment: Commented, diffs: SideDiffs): Placed | null | undefined {
  const { where, nth = [0, 1], beyond } = comment;
  const both = bothSides(comment, diffs);
  if (!both) return undefined;
  const { own, others } = both;
  const other = own.length || beyond !== 0 ? null : OTHER[where];
  const [side, places] = other ? [other, others] : [where, others.length > (beyond ?? 0) ? [] : own];
  const found = byCount(nth, places);
  return found ? { ...found, side } : null;
}

type Sided = Proven<Place> & { side: CommentSide };

function provenOn(comment: Commented & Proved, side: CommentSide, parsed: ParsedDiff | null | undefined, onlyCertain: boolean): Sided | null {
  if (!parsed) return null;
  const found = provenAmong(comment, parsed, placesLike(comment, parsed), onlyCertain);
  return found && { ...found, side };
}

/** The one of the two sides that tells; null when both do, of two lines, and neither better than the other. */
function oneOf(own: Sided | null, gone: Sided | null): Sided | null {
  if (!own || !gone) return own ?? gone;
  if (own.isCertain !== gone.isCertain) return own.isCertain ? own : gone;
  return stagedLines(own.side, own.place) === stagedLines(gone.side, gone.place) ? own : null;
}

/**
 * One with proof is where it is proved to be, on its side or on the other. Where there were places like it on the other
 * side already, only the numbers of a version that is the same take it there.
 */
function placeByProof(comment: Commented & Proved, diffs: SideDiffs): Placed | null | undefined {
  const { where, beyond } = comment;
  const other = OTHER[where];
  if (diffs[where] === undefined || (other && diffs[other] === undefined)) return undefined;
  const own = provenOn(comment, where, diffs[where], false);
  const gone = other && beyond !== undefined ? provenOn(comment, other, diffs[other], beyond > 0) : null;
  const found = oneOf(own, gone);
  return found && { ...found.place, side: found.side };
}

/** Where a comment is among the diffs of its file. Null when it is in none or it cannot be told, undefined while a diff that may tell is being read. */
function placeIn(comment: Commented, diffs: SideDiffs): Placed | null | undefined {
  const { proof } = comment;
  return proof ? placeByProof({ ...comment, proof }, diffs) : placeByCount(comment, diffs);
}

export type { CommentSide, Anchor, Place, Span, SideDiffs };

export { linesOf, hunkOf, spanOf, anchorAt, startOf, place, beyondOf, placeIn };
