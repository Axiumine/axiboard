// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The lists of Search, Trace, a symbol's page, the most called functions and Query.
import type { Hub } from '@axiboard/shared/knowledge-hubs';
import { cellText } from '@axiboard/shared/knowledge-model';
import type { CodeResults, KnowledgeSymbol, QueryTable, SearchResults, Snippet, TraceSides } from '@axiboard/shared/knowledge-model';
import { symbolRow, symbolRows, textRows } from './rows';
import type { Row, Section } from './rows';

const found = (total: number, rows: Row[]): Section => ({ id: 'found', title: `${total.toLocaleString('en-US')} found`, rows, empty: 'Nothing found.' });

export function symbolSearchSections(results: SearchResults): Section[] {
  const sections = [found(results.total, symbolRows(results.items, 'found'))];
  if (results.semantic.length) sections.push({ id: 'semantic', title: 'Close in meaning', rows: symbolRows(results.semantic, 'semantic') });
  return sections;
}

/** The symbols that hold the text, then the lines of files that are in none. */
export function codeSearchSections(results: CodeResults): Section[] {
  const raw = results.raw.map((match, i) => symbolRow({ qn: '', name: match.content.trim().slice(0, 80), label: null, file: match.file, start: match.line, end: match.line }, `raw:${i}`));
  return [found(results.total, [...symbolRows(results.items, 'found'), ...raw])];
}

export function traceSections(sides: TraceSides): Section[] {
  return [
    { id: 'callers', title: 'Called by', meta: String(sides.callersTotal), rows: symbolRows(sides.callers, 'callers'), empty: 'None' },
    { id: 'callees', title: 'Calls', meta: String(sides.calleesTotal), rows: symbolRows(sides.callees, 'callees'), empty: 'None' },
  ];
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

/** Where a symbol's code is: file:first-last. */
export function snippetPlace(snippet: Snippet): string {
  const file = snippet.file ?? '';
  if (!snippet.start) return file;
  const last = snippet.end && snippet.end !== snippet.start ? `-${snippet.end}` : '';
  return `${file}:${snippet.start}${last}`;
}

/** The code, numbered from the symbol's first line; an outline has no numbers. */
export function snippetLines(snippet: Snippet): string[] {
  const lines = snippet.source.replace(/\n$/, '').split('\n');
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
  return { title: `${table.rows.length} of ${table.total} rows`, columns: table.columns, rows: table.rows.map((row) => row.map(cellText)) };
}

/** A table without a wide screen: each row as one line. */
export function tableLines(view: TableView): Section[] {
  return [
    {
      id: 'rows',
      title: view.title,
      note: view.columns.join(' · '),
      rows: textRows(
        view.rows.map((row) => row.join(' · ')),
        'rows',
      ),
      empty: 'No rows.',
    },
  ];
}
