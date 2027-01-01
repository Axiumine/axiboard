// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The lists of Search, Trace, a symbol's page, the most called functions and Query.
import type { CodePage, SymbolPage } from '@axiboard/shared/knowledge-ask';
import type { Hub } from '@axiboard/shared/knowledge-hubs';
import { cellText, traceLayout } from '@axiboard/shared/knowledge-model';
import type { KnowledgeSymbol, Outline, QueryTable, Snippet, TraceLayoutNode, TraceSides, TraceTree } from '@axiboard/shared/knowledge-model';
import { plainText } from '../../ui/plain-text';
import { moreRow, symbolRow, symbolRows, textRows } from './rows';
import type { Row, Section } from './rows';

const many = (n: number, one: string, more: string): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : more}`;

const withMore = (rows: Row[], more: boolean, prefix: string): Row[] => (more ? [...rows, moreRow(prefix)] : rows);

function symbolPageSections(page: SymbolPage): Section[] {
  const mode = page.mode ? ` · ${page.mode}` : '';
  const none = page.semantic.length ? {} : { empty: 'Nothing found.' };
  const rows = withMore(symbolRows(page.items, 'found'), page.hasMore, 'found');
  const sections: Section[] = [{ id: 'found', title: `${page.total.toLocaleString('en-US')} found${mode}`, rows, ...none }];
  if (page.semantic.length) sections.push({ id: 'semantic', title: 'Close in meaning', rows: symbolRows(page.semantic, 'semantic') });
  return sections;
}

const NOTHING_IN_CODE = 'Nothing found. The graph leaves out the files Git ignores, such as .env, so that their secrets do not reach the agents that read it.';
const IGNORED: Section = { id: 'ignored', title: 'Nothing found', note: NOTHING_IN_CODE, rows: [{ id: 'ignored', title: 'Search the ignored files in Files', act: 'ignored' }] };

const matchesOf = (item: KnowledgeSymbol): string | undefined => (item.matches ? many(item.matches.length, 'match', 'matches') : undefined);

/** A line of a file that is in no symbol: it opens at that line. */
function rawRow(match: CodePage['raw'][number], index: number): Row {
  const file = match.file ?? '';
  const line = Number(match.line);
  return { id: `raw:${index}`, title: match.content.trim().slice(0, 160), detail: `${file}:${line}`, file, line };
}

/** The symbols that hold the text, then the lines of files that are in none. */
function codePageSections(page: CodePage): Section[] {
  const items = page.items.map((item, i) => symbolRow(item, `found:${i}`, matchesOf(item)));
  const raw = page.raw.map(rawRow);
  const title = `${many(page.total, 'symbol', 'symbols')} hold ${many(page.matches, 'match', 'matches')}`;
  const head: Section = { id: 'found', title, rows: withMore(items, page.hasMore && !raw.length, 'found') };
  if (raw.length) return [head, { id: 'raw', title: 'Outside any symbol', rows: withMore(raw, page.hasMore, 'raw') }];
  return items.length ? [head] : [head, IGNORED];
}

export function searchSections(page: SymbolPage | CodePage): Section[] {
  return page.kind === 'code' ? codePageSections(page) : symbolPageSections(page);
}

/** The two sides as lists, those the direction asks for. */
export function traceSections(sides: TraceSides, direction: string): Section[] {
  const callers: Section = { id: 'callers', title: 'Called by', meta: String(sides.callersTotal), rows: symbolRows(sides.callers, 'callers'), empty: 'None' };
  const callees: Section = { id: 'callees', title: 'Calls', meta: String(sides.calleesTotal), rows: symbolRows(sides.callees, 'callees'), empty: 'None' };
  const wanted = [direction !== 'outbound', direction !== 'inbound'];
  return [callers, callees].filter((_, i) => wanted[i]);
}

/** A node of the graph: indented by its step, marked + while its next step can be opened. */
function nodeRow(node: TraceLayoutNode): Row {
  const indent = '  '.repeat(Math.max(0, node.depth - 1));
  const mark = node.expandable ? '+' : ' ';
  const detail = node.risk ? { detail: `risk ${node.risk.toLowerCase()}` } : {};
  return { id: node.id, title: `${indent}${mark} ${node.name}`, qn: node.qn, ...detail };
}

/** The graph as a tree: who calls it above, what it calls below. */
export function treeSections(tree: TraceTree, direction: string): Section[] {
  const { nodes } = traceLayout(tree);
  const side = (id: string, title: string): Section => ({ id, title, rows: nodes.filter((n) => n.side === id).map(nodeRow), empty: 'None' });
  const root: Section = { id: 'root', title: 'Function', rows: nodes.filter((n) => n.side === 'root').map(nodeRow) };
  const callers = direction === 'outbound' ? [] : [side('callers', 'Called by')];
  const callees = direction === 'inbound' ? [] : [side('callees', 'Calls')];
  return [...callers, root, ...callees];
}

/** A mode with no calls: what codebase-memory-mcp answered instead. */
export function rawSections(raw: string): Section[] {
  return [{ id: 'raw', title: 'No calls in this mode. CBM answered:', rows: textRows(raw.split('\n').slice(0, 200), 'raw') }];
}

/** More than one symbol has the name. */
export function choiceSections(choices: readonly KnowledgeSymbol[], message?: string): Section[] {
  return [{ id: 'choices', title: 'Which one?', ...(message ? { note: message } : {}), rows: symbolRows(choices, 'choices') }];
}

/** Who calls a symbol and what it calls, by name. */
export function neighbourSections(snippet: Snippet): Section[] {
  const names = (list: readonly string[], prefix: string): Row[] => list.slice(0, 40).map((name, i) => ({ id: `${prefix}:${i}`, title: name, qn: name }));
  return [
    { id: 'callers', title: `Called by ${snippet.callers}`, rows: names(snippet.callerNames, 'callers'), empty: 'None' },
    { id: 'callees', title: `Calls ${snippet.callees}`, rows: names(snippet.calleeNames, 'callees'), empty: 'None' },
  ];
}

function outlineRow(item: KnowledgeSymbol, index: number, current: string): Row {
  const detail = [item.start ? `line ${item.start}` : '', item.qn === current ? 'this one' : ''].filter(Boolean).join(' · ');
  return { id: `outline:${index}`, title: [item.label, item.name].filter(Boolean).join(' '), detail, qn: item.qn };
}

/** The symbols of the file the symbol is in, to open one of them. */
export function outlineSections(outline: Outline | null, current: string): Section[] {
  if (!outline || !outline.items.length) return [];
  return [{ id: 'outline', title: `Outline of the file · ${outline.total.toLocaleString('en-US')}`, rows: outline.items.map((item, i) => outlineRow(item, i, current)) }];
}

/** Where a symbol's code is: file:first-last. */
export function snippetPlace(snippet: Snippet): string {
  const file = snippet.file ?? '';
  if (!snippet.start) return file;
  const last = snippet.end && snippet.end !== snippet.start ? `-${snippet.end}` : '';
  return `${file}:${snippet.start}${last}`;
}

/** The code, numbered from the symbol's first line; an outline has no numbers. */
export function snippetLines(snippet: Snippet): string[] {
  const lines = plainText(snippet.source).replace(/\n$/, '').split('\n');
  if (snippet.sourceMode === 'outline') return lines;
  const first = snippet.start ?? 1;
  return lines.map((text, i) => `${String(first + i).padStart(4, ' ')} ${text}`);
}

export function hubSections(hubs: readonly Hub[]): Section[] {
  const rows = hubs.map((hub, i): Row => ({ id: `hubs:${i}`, title: hub.name, detail: `${hub.file} · ${hub.calls} callers`, qn: hub.qn }));
  return [{ id: 'hubs', title: `The ${rows.length} most called functions`, rows, empty: 'The graph of this folder has no calls.' }];
}

export interface TableView {
  readonly title: string;
  readonly columns: readonly string[];
  readonly rows: readonly (readonly string[])[];
}

export function tableView(table: QueryTable): TableView {
  const count = `${table.rows.length.toLocaleString('en-US')} of ${many(table.total, 'row', 'rows')}`;
  const title = table.truncated ? `${count} · cut short` : count;
  return { title, columns: table.columns.map(plainText), rows: table.rows.map((row) => row.map((value) => plainText(cellText(value)))) };
}
