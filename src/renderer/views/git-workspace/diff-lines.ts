// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A unified diff drawn as HTML lines, for the Changes, History and Pull Requests views (workspace.ts gives it out).
import { present } from '../../../common/present';
import { textOr } from '../../../common/unknown-values';
import { editorGlobal } from '../../editor/factories';
import { escapeHtml } from '../../ui/utils';

/** The class of a line of a unified diff: a hunk's start, a line added or removed, a header, or none. */
function diffLineClass(line: string): string {
  if (line.startsWith('@@')) return ' hunk';
  if (line.startsWith('+') && !line.startsWith('+++')) return ' add';
  if (line.startsWith('-') && !line.startsWith('---')) return ' remove';
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored at the start, fixed words with no repetition
  if (/^(diff --git|index |--- |\+\+\+ |new file|deleted file|similarity index|rename (from|to))/.test(line)) return ' header';
  return '';
}

/** Inside a hunk the first character is the line's kind, whatever follows it. */
function hunkLineClass(sign: string | undefined): string {
  if (sign === '+') return ' add';
  return sign === '-' ? ' remove' : '';
}

/**
 * A unified diff as lines, green the added ones and red the removed ones.
 * With `filename`, and the editors' highlighter loaded (codemirror-setup.js,
 * cmHighlightLines), the code takes the editors' colours instead and the lines
 * keep only their green and red backgrounds (gitDiffCodeLines).
 */
export function gitDiffLines(diff: unknown, { filename = '' }: { filename?: string } = {}): string {
  const lines = textOr(diff).split('\n');
  const code = filename ? gitDiffCodeLines(lines, filename) : null;
  return lines
    .map((line, i) => {
      if (code && code[i] !== null) return `<span class="git-diff-line code${hunkLineClass(line[0])}"><span class="git-diff-sign">${escapeHtml(line[0] || ' ')}</span>${code[i]}</span>`;
      return `<span class="git-diff-line${diffLineClass(line)}">${line ? escapeHtml(line) : ' '}</span>`;
    })
    .join('');
}

type Highlighter = (text: string, filename: string) => string[] | null;

/** The hunk that starts at line `start`: the lines of its old side and of its new one, and where it ends. */
function hunkSides(lines: string[], start: number): { before: number[]; after: number[]; end: number } {
  const at = (n: number): string => present(lines[n], 'line of the diff');
  const before: number[] = [];
  const after: number[] = [];
  let j = start + 1;
  for (; j < lines.length && !at(j).startsWith('@@') && !at(j).startsWith('diff --git '); j++) {
    const kind = at(j)[0];
    if (kind === '-') before.push(j);
    else if (kind === '+') after.push(j);
    else if (kind === ' ' || lines[j] === '') {
      before.push(j);
      after.push(j);
    }
  }
  return { before, after, end: j };
}

/** What a side of a hunk is coloured with, and where the colours go. */
interface Painting {
  lines: string[];
  filename: string;
  highlight: Highlighter;
  out: (string | null)[];
}

/** Colours one side of a hunk as a whole; false when the highlighter gave no lines. */
function paintSide(rows: number[], { lines, filename, highlight, out }: Painting): boolean {
  if (!rows.length) return true;
  const html = highlight(rows.map((r) => present(lines[r], 'line of the diff').slice(1)).join('\n'), filename);
  if (!Array.isArray(html)) return false;
  rows.forEach((r, k) => {
    out[r] = html[k] ?? '';
  });
  return true;
}

/**
 * The code of a diff's hunks in the editors' colours: one HTML string per
 * line of `lines` inside a hunk, null for the others (headers, @@ lines, "\ No
 * newline"). Each hunk's old side (its context and removed lines) and new
 * side (its context and added lines) are coloured as wholes, so a comment or a
 * string over several lines stays one. Null when the file's language is not
 * one the editors highlight.
 */
function gitDiffCodeLines(lines: string[], filename: string): (string | null)[] | null {
  const highlight: Highlighter | null = editorGlobal('cmHighlightLines'); // null: no editor bundle in this window
  if (typeof highlight !== 'function') return null;
  const out: (string | null)[] = new Array<string | null>(lines.length).fill(null);
  const painting: Painting = { lines, filename, highlight, out };
  let i = 0;
  while (i < lines.length) {
    if (!present(lines[i], 'line of the diff').startsWith('@@')) {
      i++;
      continue;
    }
    const { before, after, end } = hunkSides(lines, i);
    // The new side last: a context line shows as it reads now.
    if (!paintSide(before, painting) || !paintSide(after, painting)) return null;
    i = end;
  }
  return out;
}
