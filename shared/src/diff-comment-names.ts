// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What names the place of a comment: the line that holds it, being less indented, and at the margin the heading of its
// block (a [section], a # title, a key or a brace that opens, the first line after an empty one or after "---"). Blocks
// that are alike but for their names are told apart by them alone (diff-comment-proof.ts). A heading that may stand in
// every block, as a key, is not enough by itself: the one above it is kept too.
//
// Shared with the desktop app and Axiboard Server: no DOM, no Node.
import type { ParsedDiff } from './git-diff-model';
import { present } from './present';

type Hunk = ParsedDiff['hunks'][number];
type Line = Hunk['lines'][number];

/** What is kept of what names a place. */
interface Naming {
  /** The lines that name it, the nearest first, without their indent. */
  names: string[];
  /** The hunk goes up to the last of them: no name is out of sight. */
  isReached: boolean;
  /** Headings above it that git says were taken from another place of the file: blocks that changed places. */
  moved: string[];
}

/** The lines from a place up to the first of its paragraph, the nearest first; `at`: which of its names that one is. */
interface Paragraph {
  at: number;
  lines: string[];
}

/** `isBrought`: the nearest name is a line the diff adds, as that of a block put there. */
type Named = Naming & { isBrought: boolean; paragraph?: Paragraph };

const CLIP = 200;
const indentOf = (text: string): number => text.length - text.trimStart().length;

/** What only closes a block, and what only opens one: neither names anything. */
const CLOSERS = new Set(['}', ']', ')']);
const BARE = new Set(['', '{', '[', '---', '}', ']', ')', '},', '],', '};', ');']);
/** After one of these the first line names the document, or the object. */
const STARTS = new Set(['---', '{']);
const TITLE = /^#{1,6} /;

const opens = (text: string): boolean => text.endsWith('{') || text.endsWith(':');
const isBracketed = (text: string): boolean => text.startsWith('[') && text.endsWith(']');
const isTitle = (text: string): boolean => TITLE.test(text) || isBracketed(text);
/** The end of a head written over several lines, as ") {" or "}: Props) {": every one of its kind has it. */
const isTail = (text: string): boolean => text.startsWith(')') || text.startsWith(']') || (text.startsWith('}') && text.charAt(1) !== ' ');
/** A line that holds others and does not say which of its kind it is. */
const isMute = (text: string): boolean => BARE.has(text) || isTail(text);
/** The head of code, as of a function or a class: it opens and has words. A key in quotes is not one. */
const isCodeHead = (text: string): boolean => opens(text) && text.includes(' ') && !text.startsWith('"');

/** 'last': no other is looked for above it. `before`: the line above, undefined where the diff does not show it. */
type Heading = 'last' | 'key' | 'first' | null;

function headingOf(text: string, before: string | undefined): Heading {
  if (BARE.has(text)) return null;
  if (isTitle(text) || isCodeHead(text) || (before !== undefined && STARTS.has(before))) return 'last';
  if (opens(text)) return 'key';
  return before === '' ? 'first' : null;
}

interface Found {
  line: Line;
  kind: Heading;
  /** It holds the place, being less indented than it; else it is a heading at the margin. */
  isHolder: boolean;
}

interface Above {
  found: Found[];
  isReached: boolean;
  /** The first line of the paragraph of the place, also where a title says better what names it. */
  paragraph?: Found | undefined;
}

/** The line above the one at `at`: '' at the start of the file, undefined where the hunk does not show it. */
const beforeOf = (lines: readonly Line[], at: number, isFromTop: boolean): string | undefined => lines[at - 1]?.text.trim() ?? (isFromTop ? '' : undefined);

interface Judged {
  kind: Heading;
  isHolder: boolean;
  /** It ends a block before the place. */
  isClosed: boolean;
}

/** What a line above is to a place as far in as `depth`: a name of it, the end of a block before it, or neither. */
function judged(line: Line, depth: number, before: string | undefined): Judged | null {
  const text = line.text.trim();
  const isHolder = indentOf(line.text) < depth;
  if (!text || (!isHolder && (depth > 0 || indentOf(line.text) > 0))) return null;
  // A block that is closed does not hold what comes after it.
  if (!isHolder && CLOSERS.has(text.charAt(0)) && !opens(text)) return { kind: null, isHolder, isClosed: true };
  const kind = headingOf(text, before);
  if (isHolder ? isMute(text) : !kind) return null;
  return { kind, isHolder, isClosed: false };
}

/** A title or the head of a block says better than a line after an empty one what that line is in. */
const isParagraph = ({ kind, isHolder }: Found): boolean => !isHolder && kind === 'first';

/**
 * Where the search ends, at a name that is enough. A line that starts with one "#" may be a comment inside a section, as
 * in a configuration file: the section is named too ("[prod]", or the first line of a YAML document). With none above,
 * only the top of the file says that there is none.
 */
function endedAt(lines: readonly Line[], at: number, found: readonly Found[], isFromTop: boolean): Above {
  const named = found.filter((each) => !isParagraph(each));
  const paragraph = found.find(isParagraph);
  if (!found.at(-1)?.line.text.startsWith('# ')) return { found: named, isReached: true, paragraph };
  const isSection = (line: Line, i: number): boolean => indentOf(line.text) === 0 && (isBracketed(line.text.trim()) || beforeOf(lines, i, isFromTop) === '---');
  const section = lines.slice(0, at).filter(isSection).at(-1);
  if (!section) return { found: named, isReached: isFromTop, paragraph };
  return { found: [...named, { line: section, kind: 'last', isHolder: false }], isReached: true, paragraph };
}

/**
 * `lines`: those of one version of the hunk; `from`: where the place starts in them; `level`: its indent. At the margin
 * the nearest heading is taken and, where it may stand in many blocks, the next one above that stands for a whole block.
 */
function walk(lines: readonly Line[], from: number, level: number, isFromTop: boolean): Above {
  const found: Found[] = [];
  let depth = level;
  for (let at = from - 1; at >= 0; at--) {
    const line = present(lines[at], 'line above');
    const one = judged(line, depth, beforeOf(lines, at, isFromTop));
    if (one?.isClosed) return { found, isReached: true, paragraph: found.find(isParagraph) };
    if (!one || (!one.isHolder && one.kind !== 'last' && found.some((each) => !each.isHolder))) continue;
    found.push({ line, kind: one.kind, isHolder: one.isHolder });
    depth = indentOf(line.text);
    if (depth === 0 && one.kind === 'last') return endedAt(lines, at, found, isFromTop);
  }
  return { found, isReached: isFromTop, paragraph: found.find(isParagraph) };
}

/** A line at the margin that is the heading of its own block, which nothing above names. */
function isOwnName(line: Line, before: string | undefined): boolean {
  const text = line.text.trim();
  if (indentOf(line.text) > 0) return false;
  if (isTitle(text) || (before !== undefined && STARTS.has(before))) return true;
  return before === '' && isCodeHead(text);
}

/** A heading, or the first line of a head written over several lines, as "function pay(". */
const isHead = (text: string, before: string | undefined): boolean => text.endsWith('(') || headingOf(text, before) !== null;

/** The headings the diff adds above `first` that it also takes away somewhere. */
function movedAbove(parsed: ParsedDiff, first: number): string[] {
  const gone = new Set(parsed.hunks.flatMap((hunk) => hunk.lines.filter((line) => line.kind === 'remove').map((line) => line.text.trim())));
  return parsed.hunks.flatMap((hunk) => {
    const now = hunk.lines.filter((line) => line.kind === 'add' || line.kind === 'context');
    const isMoved = (line: Line, at: number): boolean => line.kind === 'add' && line.index < first && gone.has(line.text.trim()) && isHead(line.text.trim(), beforeOf(now, at, false));
    return now.filter(isMoved).map((line) => line.text.trim().slice(0, CLIP));
  });
}

/** The paragraph of a place; `at` is -1 where its first line is not one of the names. */
function paragraphOf({ found, paragraph }: Above, lines: readonly Line[], from: number): Paragraph | undefined {
  if (!paragraph) return undefined;
  const text = lines.slice(lines.indexOf(paragraph.line), from).reverse();
  return { at: found.indexOf(paragraph), lines: text.map((line) => line.text.slice(0, CLIP).trim()) };
}

/** The hunk of a place whose first line is `first`. */
function hunkOf(parsed: ParsedDiff, first: number): Hunk {
  return present(
    parsed.hunks.find((one) => one.lines.some((line) => line.index === first)),
    'hunk of the place',
  );
}

/** What names the lines from `first` to `last` of a diff. Lines that are all taken away are named in the old version. */
function namingAt(parsed: ParsedDiff, first: number, last: number): Named {
  const hunk = hunkOf(parsed, first);
  const isPlaced = (line: Line): boolean => line.index >= first && line.index <= last;
  const isGone = hunk.lines.every((line) => !isPlaced(line) || line.kind === 'remove' || line.kind === 'eof');
  const other = isGone ? 'add' : 'remove';
  const lines = hunk.lines.filter((line) => line.kind !== 'eof' && line.kind !== other);
  const from = lines.findIndex(isPlaced);
  const chosen = lines.filter(isPlaced);
  const depths = chosen.filter((line) => line.text.trim()).map((line) => indentOf(line.text));
  const isFromTop = (isGone ? hunk.oldStart : hunk.newStart) <= 1;
  const moved = isGone ? [] : movedAbove(parsed, first);
  if (isOwnName(present(chosen[0], 'first line of the place'), beforeOf(lines, from, isFromTop))) return { names: [], isReached: true, moved, isBrought: false };
  const above = walk(lines, from, depths.length ? Math.min(...depths) : 0, isFromTop);
  const { found, isReached } = above;
  const names = found.map((one) => one.line.text.trim().slice(0, CLIP));
  const paragraph = paragraphOf(above, lines, from);
  return { names, isReached, moved, isBrought: found[0]?.line.kind === 'add', ...(paragraph && { paragraph }) };
}

const isAlike = (one: readonly string[], other: readonly string[]): boolean => one.length === other.length && one.every((name, i) => name === other[i]);

/** Lines were put above the first of a paragraph: the one kept is still in it, with the same lines down to the place. */
function isStillIn(name: string, paragraph: readonly string[], up: readonly string[]): boolean {
  const head = up.findIndex((line) => line.trim() === name);
  return head >= 0 && up.slice(0, head + 1).every((line, i) => paragraph[i] === line.trim());
}

/**
 * Whether the names a comment kept are those of a place; `up`: the lines it kept above itself. Where one of the two hunks
 * does not reach up to its last name, those both see must agree, and no block above may have changed places since. The
 * same where nothing names the place, as in an object of a list, whose "{" says nothing: such blocks are all that could
 * tell.
 */
function isSameName(kept: Naming, found: Naming & { paragraph?: Paragraph | undefined }, up: readonly string[] = []): boolean {
  const { paragraph } = found;
  const isName = (name: string, i: number): boolean => name === found.names[i] || (paragraph?.at === i && isStillIn(name, paragraph.lines, up));
  if (kept.isReached && found.isReached) return kept.names.length === found.names.length && kept.names.every(isName) && (kept.names.length > 0 || isAlike(kept.moved, found.moved));
  const seen = Math.min(kept.names.length, found.names.length);
  return kept.names.slice(0, seen).every(isName) && isAlike(kept.moved, found.moved);
}

/**
 * A place named by its paragraph, as no title was in sight when the comment was written, where one has come into sight
 * since: the paragraph is the same. It tells nothing of which section: its caller takes it only at the same point of the
 * same old version.
 */
function isSameParagraph(kept: Naming, found: Naming & { paragraph?: Paragraph | undefined }, up: readonly string[]): boolean {
  const { paragraph } = found;
  const [name, ...more] = kept.names;
  if (kept.isReached || name === undefined || more.length > 0 || !paragraph || !isAlike(kept.moved, found.moved)) return false;
  return paragraph.lines.at(-1) === name || isStillIn(name, paragraph.lines, up);
}

/** The lines of a place's block around it: up to its name, and down to where the block ends. */
interface Block {
  up: string[];
  down: string[];
}

/** `down` to an empty line or "---", to the next heading, or to what closes the block, its comma aside. */
function belowOf(down: readonly string[]): string[] {
  const found: string[] = [];
  for (const [at, line] of down.entries()) {
    const text = line.trim();
    const isMargin = indentOf(line) === 0;
    if (!text || text === '---' || (isMargin && headingOf(text, down[at - 1]?.trim()) === 'last')) break;
    if (isMargin && CLOSERS.has(text.charAt(0))) return [...found, text.charAt(0)];
    found.push(line);
  }
  return found;
}

/** `up` and `down`: the lines around a place, the nearest first. Null where its name is not among them. */
function blockOf({ up, down }: Block, name: string): Block | null {
  const head = up.findIndex((line) => line.trim() === name);
  return head < 0 ? null : { up: up.slice(0, head + 1), down: belowOf(down) };
}

export type { Naming };

export { namingAt, isSameName, isSameParagraph, blockOf, hunkOf };
