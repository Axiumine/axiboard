// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A job's log of GitHub or GitLab as rows: what folds, what a search finds and what shows of a line.
import { logLines } from '@axiboard/shared/actions-model';
import { parseLog, spansOf, type Span, type Style } from '@axiboard/shared/log-ansi';
import { outputText } from '../../ui/plain-text';
import type { Tone } from '../../ui/tone';

export interface Fold {
  /** How it starts. */
  readonly folded: boolean;
  /** Folded, it is not searched and a hit does not open it: a step, whose log is not on screen. */
  readonly sealed?: boolean | undefined;
}

export interface LogRow {
  readonly id: string;
  /** What the row says, without colour: what a search reads. */
  readonly text: string;
  /** The rows that fold and hold it, the outer one first. */
  readonly under: readonly string[];
  /** A row that folds the ones under it. */
  readonly fold?: Fold | undefined;
  readonly spans?: readonly Span[] | undefined;
  readonly number?: number | undefined;
  /** As GitHub writes it. */
  readonly time?: string | null | undefined;
  readonly tone?: Tone | undefined;
  readonly mark?: string | undefined;
  readonly detail?: string | undefined;
}

/** Which rows are folded: as each starts, or all open or all folded, but for the ones turned by hand. */
export interface Folds {
  readonly base: 'own' | 'open' | 'folded';
  /** Whether each row turned by hand is open: it stays so, whatever the row comes to say. */
  readonly turned: ReadonlyMap<string, boolean>;
}

export const OWN_FOLDS: Folds = { base: 'own', turned: new Map() };

export function isOpen(folds: Folds, id: string, fold: Fold): boolean {
  return folds.turned.get(id) ?? (folds.base === 'own' ? !fold.folded : folds.base === 'open');
}

export function turn(folds: Folds, id: string, fold: Fold): Folds {
  return { base: folds.base, turned: new Map(folds.turned).set(id, !isOpen(folds, id, fold)) };
}

interface Hit {
  readonly id: string;
  /** Its place among all the rows. */
  readonly at: number;
}

export interface Found {
  readonly hits: readonly Hit[];
  /** The rows that stay open while the search goes, as they hold a hit. */
  readonly holding: ReadonlySet<string>;
}

export function searchRows(rows: readonly LogRow[], folds: Folds, query: string): Found {
  const needle = query.toLowerCase();
  const hits: Hit[] = [];
  const holding = new Set<string>();
  const shut = new Set<string>();
  if (!needle) return { hits, holding };
  for (const [at, row] of rows.entries()) {
    if (row.under.some((id) => shut.has(id))) continue;
    if (row.fold?.sealed && !isOpen(folds, row.id, row.fold)) shut.add(row.id);
    if (!row.text.toLowerCase().includes(needle)) continue;
    hits.push({ id: row.id, at });
    for (const id of row.under) holding.add(id);
  }
  return { hits, holding };
}

/** The rows no folded one hides. */
export function visibleRows(rows: readonly LogRow[], folds: Folds, holding: ReadonlySet<string>): LogRow[] {
  const shut = new Set<string>();
  return rows.filter((row) => {
    if (row.under.some((id) => shut.has(id))) return false;
    if (row.fold && !holding.has(row.id) && !isOpen(folds, row.id, row.fold)) shut.add(row.id);
    return true;
  });
}

const KINDS: Partial<Record<string, Pick<LogRow, 'tone' | 'mark'>>> = {
  error: { tone: 'danger', mark: '✕ ' },
  warning: { tone: 'warning', mark: '! ' },
  notice: { tone: 'info', mark: 'i ' },
  command: { tone: 'accent' },
  debug: { tone: 'muted' },
  section: { tone: 'accent' },
};

const ESC = '\u001b';

/** What follows an escape character, without the sequences that are not of colours: their words would be drawn. */
function unescaped(part: string): string {
  const kind = part.charAt(0);
  // A character set, and the end of a link or of a window's name.
  if (kind === '(' || kind === ')') return part.slice(2);
  if (kind === '\\') return part.slice(1);
  if (kind !== ']') return `${ESC}${part}`;
  // A link or a window's name, up to its bell or, without one, to the escape that ends it; never past its line.
  const bell = part.indexOf('\u0007');
  const line = part.indexOf('\n');
  if (bell >= 0 && (line < 0 || bell < line)) return part.slice(bell + 1);
  return line < 0 ? '' : part.slice(line);
}

const coloursOnly = (text: string): string =>
  text
    .split(ESC)
    .map((part, at) => (at === 0 ? part : unescaped(part)))
    .join('');

/** A line with codes: the words a search reads are without them, and its colours are drawn from them. */
function coloured(line: string): Pick<LogRow, 'text' | 'spans'> {
  if (!line.includes(ESC)) return { text: line };
  const spans = spansOf(coloursOnly(line));
  return { text: spans.map((span) => span.text).join(''), spans };
}

/** A log of GitHub Actions, its groups folded as GitHub opens them. `under` holds the whole of it, as a step does. */
export function actionsRows(text: string, { prefix, under }: Readonly<{ prefix: string; under: readonly string[] }>): LogRow[] {
  if (!text) return [];
  return logLines(text).map((line, at) => ({
    id: `${prefix}:${at}`,
    ...coloured(line.text),
    under: line.group === null ? under : [...under, `${prefix}:${line.group}`],
    fold: line.kind === 'group' ? { folded: true } : undefined,
    number: at + 1,
    time: line.time,
    ...KINDS[line.kind],
  }));
}

/** A log of a GitLab job, with its colours, and the sections of its runner folded as they say. */
export function gitlabRows(text: string): LogRow[] {
  if (!text) return [];
  return parseLog(coloursOnly(text)).map((line) => ({
    id: String(line.n),
    text: line.text,
    spans: line.spans,
    under: line.inside.map((index) => String(index + 1)),
    fold: line.header ? { folded: line.header.collapsed } : undefined,
    number: line.n,
  }));
}

export interface Piece {
  readonly text: string;
  readonly style: Style;
  /** What the search looks for. */
  readonly hit: boolean;
}

/** A span as it is drawn, cut where the search finds its words. */
function split({ text: raw, style }: Span, needle: string): Piece[] {
  const text = outputText(raw).replaceAll('\t', '    ').replaceAll('\n', ' ');
  const pieces: Piece[] = [];
  const lower = text.toLowerCase();
  let from = 0;
  for (let at = needle ? lower.indexOf(needle) : -1; at >= 0; at = lower.indexOf(needle, from)) {
    pieces.push({ text: text.slice(from, at), style, hit: false }, { text: text.slice(at, at + needle.length), style, hit: true });
    from = at + needle.length;
  }
  pieces.push({ text: text.slice(from), style, hit: false });
  return pieces;
}

export interface Columns {
  /** In lower case; '' for no search. */
  readonly needle: string;
  readonly left: number;
  readonly width: number;
}

/** What shows of a row: `width` columns of it from `left`. */
export function piecesOf(row: LogRow, { needle, left, width }: Columns): Piece[] {
  const shown: Piece[] = [];
  let start = 0;
  for (const piece of (row.spans ?? [{ text: row.text, style: {} }]).flatMap((span) => split(span, needle))) {
    const text = piece.text.slice(Math.max(0, left - start), Math.max(0, left + width - start));
    if (text) shown.push({ ...piece, text });
    start += piece.text.length;
  }
  return shown;
}
