// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The lists of the Node Knowledge views: rows under titles, which the views draw and pick from. A state is said in words,
// never by colour alone.
import type { KnowledgeSymbol } from '@axiboard/shared/knowledge-model';
import type { Choice } from '../../ui/contract';

export interface Row extends Choice {
  /** A symbol to open. */
  readonly qn?: string;
  /** A folder or a file of the computer the row is about. */
  readonly path?: string;
  /** A file of the folder to open in Files, and the line. */
  readonly file?: string;
  readonly line?: number;
  /** The folder whose graph or files the row is about, when it is not the one shown. */
  readonly folder?: string;
  /** What the row does instead of opening something. */
  readonly act?: 'more' | 'ignored';
  /** The symbols of a call cycle, one to pick. */
  readonly members?: readonly string[];
}

export interface Section {
  readonly id: string;
  readonly title: string;
  readonly meta?: string;
  /** A sentence above the rows. */
  readonly note?: string;
  readonly rows: readonly Row[];
  /** Said when there is no row. */
  readonly empty?: string;
}

function where(item: KnowledgeSymbol): string {
  if (!item.file) return '';
  return item.start ? `${item.file}:${item.start}` : item.file;
}

/** Where it is, the hop and the risk, in words. */
function detailOf(item: KnowledgeSymbol, extra: string | undefined): string {
  const hop = item.hop == null ? '' : `hop ${item.hop}`;
  const risk = item.risk ? `risk ${item.risk.toLowerCase()}` : '';
  return [where(item), extra, hop, risk].filter(Boolean).join(' · ');
}

/** A symbol of any list: its name and kind; where it is, and the hop and the risk when there are. */
export function symbolRow(item: KnowledgeSymbol, id: string, extra?: string): Row {
  const detail = detailOf(item, extra);
  const name = item.name || item.qn;
  const title = item.label ? `${name} [${item.label}]` : name;
  return { id, title, ...(detail ? { detail } : {}), ...(item.qn ? { qn: item.qn } : {}) };
}

export function symbolRows(items: readonly KnowledgeSymbol[], prefix: string, extra?: (item: KnowledgeSymbol, index: number) => string | undefined): Row[] {
  return items.map((item, i) => symbolRow(item, `${prefix}:${i}`, extra?.(item, i)));
}

export function textRows(lines: readonly string[], prefix: string): Row[] {
  return lines.map((title, i) => ({ id: `${prefix}:${i}`, title }));
}

/** The row that asks for the next page of a list. */
export const moreRow = (prefix: string): Row => ({ id: `${prefix}:more`, title: 'More…', act: 'more' });

/** "3 files", "1 file". */
export function counted(n: number, word: string): string {
  const plural = n === 1 ? word : `${word}s`;
  return `${n.toLocaleString('en-US')} ${plural}`;
}

/** Does `open` with the symbol a row names; a row that names none does nothing. */
export const openNamed =
  (open: (name: string) => void) =>
  ({ qn }: Row): void => {
    [qn].filter((name): name is string => !!name).forEach((name) => open(name));
  };
