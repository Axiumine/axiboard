// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tree of a JSON file as the rows that show: what is open, and of a long list or object the first page of it, with
// a row that asks for more, as the desktop's reader has them.
import { AUTO_OPEN_CHILDREN, PAGE_SIZE, childCount, childrenOf, nounOf, scalarText, type JsonChild, type JsonReaderNode } from '@axiboard/shared/json-reader';

export interface JsonRow {
  /** The node's path; a row that asks for more has its container's, with a mark of its own. */
  readonly key: string;
  readonly depth: number;
  readonly title: string;
  /** How many keys or items it holds, and whether its own key is repeated. */
  readonly detail: string;
  readonly duplicate: boolean;
  /** Open or closed; null for a row with nothing to open. */
  readonly open: boolean | null;
  /** The container whose next page this row asks for. */
  readonly more: string | null;
}

export interface JsonShown {
  readonly open: ReadonlySet<string>;
  /** How many children a container shows, once more than the first page was asked. */
  readonly pages: ReadonlyMap<string, number>;
}

/** A longer value is cut: the row is one line. */
const MOST_CHARACTERS = 2000;

const BRACES = { object: ['{', '}'], array: ['[', ']'] } as const;

/** At first the top is open, and its containers too while there are few. */
export function firstOpen(root: JsonReaderNode): Set<string> {
  const open = new Set(['']);
  if (root.type !== 'object' && root.type !== 'array') return open;
  if (childCount(root) <= AUTO_OPEN_CHILDREN) for (const child of childrenOf(root, '', AUTO_OPEN_CHILDREN)) open.add(child.path);
  return open;
}

function named(child: JsonChild | null): string {
  if (!child) return '';
  return child.index ? `${child.name}: ` : `${JSON.stringify(child.name)}: `;
}

interface Place {
  readonly child: JsonChild | null;
  readonly depth: number;
}

/** What every row of a node has: its path, depth and whether its key is repeated. */
function placed({ child, depth }: Place): Pick<JsonRow, 'key' | 'depth' | 'duplicate' | 'more'> {
  return { key: child?.path ?? '', depth, duplicate: child?.duplicate ?? false, more: null };
}

function rowOf(node: JsonReaderNode, place: Place, { open }: JsonShown): JsonRow {
  const base = placed(place);
  const name = named(place.child);
  const repeated = base.duplicate ? 'duplicate key' : '';
  if (node.type !== 'object' && node.type !== 'array') return { ...base, title: `${name}${scalarText(node).slice(0, MOST_CHARACTERS)}`, detail: repeated, open: null };
  const [brace, close] = BRACES[node.type];
  const count = childCount(node);
  if (!count) return { ...base, title: `${name}${brace}${close}`, detail: repeated, open: null };
  const opened = open.has(base.key);
  const shape = opened ? brace : `${brace}…${close}`;
  return { ...base, title: `${name}${shape}`, detail: [repeated, `${count} ${nounOf(node.type, count)}`].filter(Boolean).join(' · '), open: opened };
}

function add(rows: JsonRow[], node: JsonReaderNode, place: Place, shown: JsonShown): void {
  const row = rowOf(node, place, shown);
  rows.push(row);
  if (!row.open || (node.type !== 'object' && node.type !== 'array')) return;
  const page = shown.pages.get(row.key) ?? PAGE_SIZE;
  const depth = place.depth + 1;
  for (const child of childrenOf(node, row.key, page)) add(rows, child.node, { child, depth }, shown);
  const left = childCount(node) - page;
  if (left > 0) rows.push({ key: `${row.key}#more`, depth, title: `Show ${Math.min(PAGE_SIZE, left)} more (${left} left)`, detail: '', duplicate: false, open: null, more: row.key });
}

export function jsonRows(root: JsonReaderNode, shown: JsonShown): JsonRow[] {
  const rows: JsonRow[] = [];
  add(rows, root, { child: null, depth: 0 }, shown);
  return rows;
}
