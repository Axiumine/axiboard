// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The content of a widget as lines of text: the few shapes every app draws, in characters.
import type { Action, Bar, Body, Cell, IconName, Row, RowButton, Tone as WidgetTone } from '@axiboard/shared/overview/types';
import { barText } from '../../ui/bar';
import type { Tone } from '../../ui/tone';

/** A line of a panel; with something to do, the cursor can stand on it. */
export interface Entry {
  readonly key: string;
  readonly text: string;
  readonly tone?: Tone | undefined;
  readonly strong?: boolean | undefined;
  readonly detail?: string | undefined;
  readonly open?: Action | undefined;
  /** What ticking it does. */
  readonly check?: Action | undefined;
  readonly buttons?: readonly RowButton[] | undefined;
}

export const isSelectable = (entry: Entry): boolean => entry.open !== undefined || entry.check !== undefined || !!entry.buttons?.length;

const GLYPHS: Readonly<Record<IconName, string>> = {
  session: '▸',
  question: '?',
  check: '✓',
  cross: '✗',
  clock: '◷',
  play: '▶',
  pause: '‖',
  branch: '⎇',
  pull: '⇄',
  merge: '⇉',
  issue: '◉',
  file: '·',
  folder: '▤',
  commit: '●',
  tree: '⌥',
  job: '⚙',
  money: '$',
  tool: '✦',
  server: '▣',
  shield: '⛨',
  graph: '⎔',
  phase: '◆',
  todo: '☐',
  note: '✎',
  dot: '•',
  github: 'GH',
  gitlab: 'GL',
};

const TONES: Readonly<Record<WidgetTone, Tone | undefined>> = { neutral: undefined, good: 'ok', warn: 'warning', bad: 'danger', busy: 'accent', info: 'info' };

export const toneOf = (tone: WidgetTone | undefined): Tone | undefined => (tone ? TONES[tone] : undefined);

const joined = (parts: readonly (string | undefined)[], by = '  '): string => parts.filter(Boolean).join(by);

function markOf({ check, icon }: Row): string {
  if (!check) return GLYPHS[icon];
  return check.done ? '[x]' : '[ ]';
}

function rowEntry(row: Row): Entry {
  if (row.isHeading) return { key: row.key, text: row.text, strong: true, tone: 'accent' };
  const share = row.share === undefined ? undefined : barText(row.share, 8);
  const text = `${'  '.repeat(row.indent ?? 0)}${markOf(row)} ${joined([row.text, row.state, share, row.meta])}`;
  return { key: row.key, text, tone: toneOf(row.tone), detail: row.detail, open: row.open, check: row.check?.action, buttons: row.buttons };
}

const figureEntry = ({ key, value, label, tone, open }: Extract<Body, { kind: 'figures' }>['figures'][number]): Entry => ({ key: `figure:${key}`, text: `${value} ${label}`, tone: toneOf(tone), open });

function barEntry(bar: Bar, width: number): Entry {
  const second = bar.second ? `  ${barText(bar.second.share, 8)} ${bar.second.text}` : '';
  const size = bar.second ? 8 : 14;
  return { key: bar.key, text: `${bar.label.slice(0, width).padEnd(width)} ${barText(bar.share, size)} ${bar.text}${second}`, tone: toneOf(bar.tone), open: bar.open };
}

const LEVELS = ['·', '░', '▒', '▓', '█'] as const;

/** A tone is told by a mark of its own, as a colour alone tells nothing. */
function cellText(cell: Cell): string {
  if (cell.tone === 'bad') return '✗';
  if (cell.tone === 'good') return '✓';
  return cell.tone === 'warn' ? '!' : LEVELS[cell.level];
}

/** The cells column by column, as the desktop lays a strip out. */
function stripEntries({ cells, rowsPerColumn, caption }: Extract<Body, { kind: 'strip' }>): Entry[] {
  const rows = Array.from({ length: Math.min(rowsPerColumn, cells.length) }, (_, row) => cells.filter((_cell, at) => at % rowsPerColumn === row));
  return [...rows.map((row, at): Entry => ({ key: `strip:${at}`, text: row.map(cellText).join('') })), { key: 'caption', text: caption, tone: 'muted' }];
}

function rowsEntries(body: Extract<Body, { kind: 'rows' }>): Entry[] {
  const heading: Entry[] = body.heading ? [{ key: 'heading', text: body.heading, strong: true }] : [];
  const none: Entry[] = !body.rows.length && body.none ? [{ key: 'none', text: body.none, tone: 'muted' }] : [];
  const add: Entry[] = body.addTodo ? [{ key: 'add-todo', text: '+ Add a todo', tone: 'accent', open: { op: 'add-todo', text: '' } }] : [];
  return [...heading, ...(body.figures ?? []).map(figureEntry), ...body.rows.map(rowEntry), ...none, ...add];
}

function barsEntries({ bars, series }: Extract<Body, { kind: 'bars' }>): Entry[] {
  const width = Math.min(18, Math.max(0, ...bars.map((bar) => bar.label.length)));
  const legend: Entry[] = series ? [{ key: 'series', text: `${series[0]}, then ${series[1]}`, tone: 'muted' }] : [];
  return [...legend, ...bars.map((bar) => barEntry(bar, width))];
}

const OF_BODY: { [K in Body['kind']]: (body: Extract<Body, { kind: K }>) => Entry[] } = {
  rows: rowsEntries,
  figures: ({ figures }) => figures.map(figureEntry),
  bars: barsEntries,
  strip: stripEntries,
  text: ({ lines }) => lines.map(({ text, strong }, at) => ({ key: `line:${at}`, text, strong })),
  // Its rows are made apart (own.ts).
  own: () => [],
};

const entriesOfKind = <K extends Body['kind']>(kind: K, body: Extract<Body, { kind: K }>): Entry[] => OF_BODY[kind](body);

export const bodyEntries = (body: Body): Entry[] => entriesOfKind(body.kind, body);

export const rowEntries = (rows: readonly Row[]): Entry[] => rows.map(rowEntry);
