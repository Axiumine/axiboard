// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Reading what `git merge-tree --write-tree -z` writes, with --name-only --messages and with --no-messages, and the
// conflict markers of the files it merged. The commits given to merge-tree are full hashes, so a marker is known by the hash after it, and a line of the
// file that only looks like one is not taken for it.

import type { BlockChoice, ConflictBlock } from '../common/pull-conflicts';
import { withOwnEnds } from './text-line-ends';

/** The lines kept around a conflict. */
const CONTEXT_LINES = 3;
/** The most lines the blocks of one file carry. */
export const MAX_FILE_LINES = 600;

export interface MergedTree {
  tree: string;
  paths: string[];
  /** What git says of the conflicts: the kind, the paths it is about and the words. */
  messages: { kind: string; paths: string[]; words: string }[];
}

/**
 * The tree, then the conflicting paths up to an empty field, then the messages: how many paths, the paths, the kind of
 * message and its words.
 */
export function parseMergeTree(output: string): MergedTree {
  const fields = output.split('\0');
  const end = fields.indexOf('', 1);
  const messages: MergedTree['messages'] = [];
  let at = end + 1;
  while (end > 0 && Number(fields[at]) > 0) {
    const count = Number(fields[at]);
    const [kind = '', words = ''] = fields.slice(at + count + 1, at + count + 3);
    if (kind.startsWith('CONFLICT')) messages.push({ kind, paths: fields.slice(at + 1, at + count + 1), words: words.trim() });
    at += count + 3;
  }
  return { tree: fields.slice(0, 1).join(''), paths: end > 0 ? fields.slice(1, end) : [], messages };
}

/** A side's file of a conflicting path. */
export interface SideEntry {
  mode: string;
  sha: string;
}

/** What each side has of a conflicting path; a side that no longer has the file has none. */
export interface Sides {
  ours?: SideEntry;
  theirs?: SideEntry;
}

/** The stage git gives a side's file: 1 is the common one. */
const STAGES = new Map<string, keyof Sides>([
  ['2', 'ours'],
  ['3', 'theirs'],
]);

/**
 * The sides of each conflicting path as the merge has them, under its new name where a side renamed it: after the tree,
 * `mode sha stage\tpath` up to an empty field.
 */
export function parseStages(output: string): Map<string, Sides> {
  const found = new Map<string, Sides>();
  for (const field of output.split('\0').slice(1)) {
    const tab = field.indexOf('\t');
    const [mode, sha, stage] = field.slice(0, Math.max(tab, 0)).split(' ');
    if (!mode || !sha || !stage) break;
    const path = field.slice(tab + 1);
    const side = STAGES.get(stage);
    if (side) found.set(path, { ...found.get(path), [side]: { mode, sha } });
  }
  return found;
}

/** Where a conflict is in the lines of a merged file: its first marker, its sides' markers and its last one. */
interface Region {
  start: number;
  /** The marker of the common lines, -1 when git did not write them. */
  base: number;
  middle: number;
  end: number;
}

const bare = (line: string): string => (line.endsWith('\r') ? line.slice(0, -1) : line);

/** The marker of the common lines, or the one between the two sides, when `line` is one of them. */
function markInside(open: Region, line: string, at: number): void {
  if (open.middle >= 0) return;
  if (line.startsWith('|||||||')) open.base = at;
  else if (line === '=======') open.middle = at;
}

/** The conflicts written in a merged file, in order; one that never ends is not one. */
function regionsOf(lines: readonly string[], ours: string, theirs: string): Region[] {
  const found: Region[] = [];
  let open: Region | null = null;
  for (const [at, raw] of lines.entries()) {
    const line = bare(raw);
    if (!open) {
      if (line.startsWith(`<<<<<<< ${ours}`)) open = { start: at, base: -1, middle: -1, end: -1 };
    } else if (open.middle >= 0 && line.startsWith(`>>>>>>> ${theirs}`)) {
      found.push({ ...open, end: at });
      open = null;
    } else markInside(open, line, at);
  }
  return found;
}

const oursOf = (lines: readonly string[], { start, base, middle }: Region): string[] => lines.slice(start + 1, base < 0 ? middle : base);
const theirsOf = (lines: readonly string[], { middle, end }: Region): string[] => lines.slice(middle + 1, end);

function blockAt(lines: readonly string[], region: Region, shown: number): ConflictBlock {
  const { start, base, middle, end } = region;
  return {
    line: start + 1,
    before: lines.slice(Math.max(shown + 1, start - CONTEXT_LINES), start),
    ours: oursOf(lines, region),
    base: base < 0 ? null : lines.slice(base + 1, middle),
    theirs: theirsOf(lines, region),
    after: lines.slice(end + 1, end + 1 + CONTEXT_LINES),
  };
}

const sizeOf = ({ ours, base, theirs }: ConflictBlock): number => [ours, theirs, ...(base ? [base] : [])].reduce((all, side) => all + side.length, 0);

/** The conflicts written in a merged file; `cut` when they are more than the page takes. */
export function conflictBlocks(text: string, ours: string, theirs: string): { blocks: ConflictBlock[]; cut: boolean } {
  const lines = text.replace(/\r?\n$/, '').split(/\r?\n/);
  const blocks: ConflictBlock[] = [];
  let taken = 0;
  let previousEnd = -1;
  for (const region of regionsOf(lines, ours, theirs)) {
    // The lines after the block before stop where this one starts, and are not shown again before it.
    const last = blocks.at(-1);
    if (last) last.after = last.after.slice(0, region.start - previousEnd - 1);
    const block = blockAt(lines, region, previousEnd + (last?.after.length ?? 0));
    taken += sizeOf(block);
    if (taken > MAX_FILE_LINES) return { blocks, cut: true };
    blocks.push(block);
    previousEnd = region.end;
  }
  return { blocks, cut: false };
}

const ended = (lines: readonly string[]): string => lines.map((line) => `${line}\n`).join('');

/**
 * A typed text as lines of the file: none for an empty one, each with a CR in a file that has them. Where the sides it
 * was typed from have both kinds, each line takes the end of the one it comes from.
 */
function typed(text: string, sides: readonly string[], crlf: boolean): string[] {
  if (text === '') return [];
  // The file is handled byte by byte (latin1), so the text goes in as its UTF-8 bytes.
  const bytes = Buffer.from(text, 'utf8').toString('latin1').replaceAll('\r\n', '\n');
  const lines = (bytes.endsWith('\n') ? bytes.slice(0, -1) : bytes).split('\n');
  const withCr = sides.filter((line) => line.endsWith('\r')).length;
  if (withCr > 0 && withCr < sides.length) return withOwnEnds(ended(sides), ended(lines)).split('\n').slice(0, -1);
  return crlf ? lines.map((line) => `${line}\r`) : lines;
}

function chosenLines(lines: readonly string[], region: Region, choice: BlockChoice | undefined): string[] {
  if (choice === 'ours') return oursOf(lines, region);
  if (choice === 'both') return [...oursOf(lines, region), ...theirsOf(lines, region)];
  if (typeof choice === 'object') {
    const isMarkerCr = lines
      .slice(region.start, region.start + 1)
      .join('')
      .endsWith('\r');
    return typed(choice.text, [...oursOf(lines, region), ...theirsOf(lines, region)], isMarkerCr);
  }
  return theirsOf(lines, region);
}

/**
 * The sides whose own end the resolved file takes: git ends a side's last line before its marker, so when a conflict
 * reaches the end of the merged file, what that side ended with is not in it. None when no conflict does, and for a
 * text that was typed away or typed with an end of its own; both for a typed text, which is neither's.
 */
export function sidesAtEnd(text: string, ours: string, theirs: string, choices: readonly BlockChoice[]): ('ours' | 'theirs')[] {
  const lines = text.split('\n');
  const region = regionsOf(lines, ours, theirs).at(-1);
  if (!region || lines.slice(region.end + 1).join('\n') !== '') return [];
  const choice = choices.at(-1);
  if (typeof choice === 'object') return choice.text === '' || choice.text.endsWith('\n') ? [] : ['ours', 'theirs'];
  if (choice === 'both') return [theirsOf(lines, region).length ? 'theirs' : 'ours'];
  return choice === 'ours' ? ['ours'] : ['theirs'];
}

/** `resolved` without the last line's end when none of `sides` (the files of the sides, latin1) ends with one. */
export function asItEnded(resolved: string, sides: readonly string[]): string {
  if (!sides.length || !resolved.endsWith('\n') || sides.some((side) => side === '' || side.endsWith('\n'))) return resolved;
  const cut = resolved.slice(0, -1);
  // In a file with CRLF git put a whole CRLF before its marker.
  return cut.endsWith('\r') && !sides.some((side) => side.endsWith('\r')) ? cut.slice(0, -1) : cut;
}

/**
 * A merged file (its bytes read as latin1) with each conflict replaced by its choice; null when the choices are not one
 * for each conflict.
 */
export function resolveText(text: string, ours: string, theirs: string, choices: readonly BlockChoice[]): string | null {
  const lines = text.split('\n');
  const regions = regionsOf(lines, ours, theirs);
  if (!regions.length || regions.length !== choices.length) return null;
  const out: string[] = [];
  let next = 0;
  for (const [i, region] of regions.entries()) {
    out.push(...lines.slice(next, region.start), ...chosenLines(lines, region, choices[i]));
    next = region.end + 1;
  }
  out.push(...lines.slice(next));
  return out.join('\n');
}
