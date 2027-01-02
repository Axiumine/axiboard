// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Query: openCypher on the folder's graph, or on what the graph missed, with examples and saved queries.
import type { ReactNode } from 'react';
import { CYPHER_EXAMPLES } from '@axiboard/shared/knowledge-model';
import type { QueryTable } from '@axiboard/shared/knowledge-model';
import { useKeys, useShell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { Message } from '../../ui/state';
import { Table } from '../../ui/table';
import { createKept } from '../files/kept';
import { runCypher } from './data';
import { askInsert, askQuery, forgetQuery, saveQuery } from './saved-queries';
import type { Editing } from './saved-queries';
import { wrap } from './section-list';
import { tableView } from './sections-code';
import type { TableView } from './sections-code';
import type { TabProps } from './tab-props';
import { createAsks, useAsked, useRun } from './use-actions';

interface Line {
  readonly id: string;
  readonly cells: readonly string[];
}

function Result({ view, focused }: Readonly<{ view: TableView; focused: boolean }>): ReactNode {
  const lines = view.rows.map((cells, i): Line => ({ id: String(i), cells }));
  const columns = view.columns.map((title, i) => ({ title, text: (line: Line) => line.cells[i] ?? '' }));
  return (
    <>
      <Message text={view.title} />
      <Table items={lines} columns={columns} keyOf={(line) => line.id} focused={focused} empty="No rows." />
    </>
  );
}

const FIRST: Editing = {
  text: CYPHER_EXAMPLES.slice(0, 1)
    .map((example) => example.query)
    .join(''),
  graph: 'code',
  picked: null,
};
const OTHER_GRAPH = { code: 'missed', missed: 'code' } as const;
const ASK_OTHER = { code: 'ask the gaps', missed: 'ask the code' } as const;
const START = 'Ask the graph in Cypher (read-only: MATCH, WHERE, WITH, RETURN, ORDER BY, aggregates). Run with r.';

const useKeptEditing = createKept<Editing>();

/** A table with the query it answers: More asks for its next rows, whatever is written since. */
type Ran = QueryTable & { readonly ran: Pick<Editing, 'graph'> & { readonly query: string } };

const useKeptTable = createAsks<Ran>();

/** The most lines of the query that show above its table: a long one would leave the rows no room. */
const QUERY_LINES = 6;

function queryLines(text: string): string[] {
  const lines = plainText(text)
    .split('\n')
    .flatMap((line) => wrap(line, 76));
  const left = lines.length - QUERY_LINES + 1;
  return left > 1 ? [...lines.slice(0, QUERY_LINES - 1), `… ${left} more lines (e shows the whole query)`] : lines;
}

function useQuery({ projectId, folder }: TabProps) {
  const { link } = useShell();
  const at = { projectId, folder: folder.path };
  const key = `${projectId}\n${folder.path}`;
  const [editing, keep] = useKeptEditing(key, () => FIRST);
  const result = useAsked(useKeptTable(key));
  const change = (patch: Partial<Editing>): void => keep((was) => ({ ...was, ...patch }));
  const start = (): void => {
    const ran = { query: editing.text, graph: editing.graph };
    if (ran.query.trim()) result.ask(async () => ({ ...(await runCypher(link, at, ran)), ran }));
  };
  /** The next rows, after those shown. */
  const more = (shown: Ran): void =>
    result.ask(async () => {
      const page = await runCypher(link, at, { ...shown.ran, offset: shown.rows.length });
      return { ...page, rows: shown.rows.concat(page.rows), ran: shown.ran };
    });
  return { at, editing, change, result, start, more };
}

type Querying = ReturnType<typeof useQuery>;

function useWriteKeys({ focused, status, projectId, reload }: TabProps, { at, editing, change, result }: Querying): void {
  const { link, dialogs } = useShell();
  const task = useRun();
  const saved = status.settings.savedQueries;
  const edit = (): void =>
    task(async () => {
      const text = await dialogs.prompt({ title: 'Cypher query', label: 'Such as MATCH (f:Function) RETURN f.name LIMIT 20', verb: 'set', initial: editing.text, multiline: true });
      if (text !== null) change({ text, picked: null });
    });
  const save = (): void =>
    task(async () => {
      if (await saveQuery(dialogs, link, projectId, editing.text)) reload();
    });
  // The saved query the text was taken from, if it is still kept.
  const chosen = saved.find((_, i) => i === editing.picked);
  const forget = (): void =>
    task(async () => {
      if (!chosen || !(await forgetQuery(dialogs, link, projectId, chosen))) return;
      change({ picked: null });
      reload();
    });
  const swap = (): void => {
    change({ graph: OTHER_GRAPH[editing.graph] });
    result.clear();
  };
  useKeys(focused, [
    { key: 'e', label: 'edit', run: edit },
    { key: 'x', label: 'examples', run: () => task(async () => change(await askQuery(dialogs, saved))) },
    { key: 'i', label: 'insert', run: () => task(async () => change(await askInsert(dialogs, link, at, editing.text))) },
    { key: 'm', label: ASK_OTHER[editing.graph], run: swap },
    { key: 's', label: 'save query', run: save },
    { key: 'd', label: chosen ? 'forget' : '', run: forget },
  ]);
}

export function QueryTab(props: TabProps): ReactNode {
  const querying = useQuery(props);
  const { editing, result, start, more } = querying;
  useWriteKeys(props, querying);
  const table = result.data;
  const next = table?.hasMore ? table : null;
  useKeys(props.focused, [
    { key: 'r', label: 'run', run: start },
    { key: 'o', label: next ? 'more' : '', run: () => (next ? more(next) : undefined) },
  ]);
  return (
    <>
      <Message text={`Graph: ${editing.graph === 'code' ? 'Code' : 'Gaps'}`} />
      {queryLines(editing.text).map((line, i) => (
        <Message key={i} text={line} tone="text" />
      ))}
      {result.loading ? <Message text="Running…" /> : null}
      {result.error ? <Message text={result.error} tone="danger" /> : null}
      {table ? <Result view={tableView(table)} focused={props.focused} /> : wrap(START).map((line) => <Message key={line} text={line} />)}
    </>
  );
}
