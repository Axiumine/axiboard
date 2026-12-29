// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Query: openCypher on the folder's graph, or on what the graph missed.
import { useState, type ReactNode } from 'react';
import { CYPHER_EXAMPLES } from '@axiboard/shared/knowledge-model';
import type { QueryTable } from '@axiboard/shared/knowledge-model';
import { useKeys, useShell } from '../../ui/hooks';
import { Message } from '../../ui/state';
import { Table } from '../../ui/table';
import { runCypher } from './data';
import { tableView } from './sections-code';
import type { TableView } from './sections-code';
import type { TabProps } from './tab-props';
import { useAsked, useRun } from './use-actions';
import { wrap } from './section-list';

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

const FIRST = CYPHER_EXAMPLES.slice(0, 1)
  .map((example) => example.query)
  .join('');

const OTHER_GRAPH = { code: 'missed', missed: 'code' } as const;
const ASK_OTHER = { code: 'ask the gaps', missed: 'ask the code' } as const;

export function QueryTab({ projectId, folder, status, focused }: TabProps): ReactNode {
  const { link, dialogs } = useShell();
  const [text, setText] = useState(FIRST);
  const [graph, setGraph] = useState<'code' | 'missed'>('code');
  const result = useAsked<QueryTable>();
  const run = useRun();
  const examples = [...CYPHER_EXAMPLES, ...status.settings.savedQueries];
  const edit = (): void =>
    run(async () => {
      const written = await dialogs.prompt({ title: 'Cypher query', initial: text, multiline: true });
      if (written !== null) setText(written);
    });
  const pick = (): void =>
    run(async () => {
      const picked = await dialogs.pick({ title: 'Queries', choices: examples.map((q, i) => ({ id: String(i), title: q.name || q.query })) });
      const found = examples[Number(picked ?? -1)];
      if (found) setText(found.query);
    });
  const start = (): void => {
    if (text.trim()) result.ask(() => runCypher(link, { projectId, folder: folder.path }, { query: text, graph }));
  };
  useKeys(focused, [
    { key: 'e', label: 'edit', run: edit },
    { key: 'x', label: 'examples', run: pick },
    { key: 'm', label: ASK_OTHER[graph], run: () => setGraph((was) => OTHER_GRAPH[was]) },
    { key: 'r', label: 'run', run: start },
  ]);
  return (
    <>
      <Message text={`Graph: ${graph === 'code' ? 'Code' : 'Gaps'}`} />
      {wrap(text).map((line, i) => (
        <Message key={i} text={line} tone="text" />
      ))}
      {result.loading ? <Message text="Running…" /> : null}
      {result.error ? <Message text={result.error} tone="danger" /> : null}
      {result.data ? <Result view={tableView(result.data)} focused={focused} /> : null}
    </>
  );
}
