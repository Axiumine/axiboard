// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The code graphs of codebase-memory-mcp: how much they take, and deleting or indexing them again.
import { useState, type ReactNode } from 'react';
import { noGraphsText } from '@axiboard/shared/graph-groups';
import { formatDisk } from '@axiboard/shared/process-usage';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Message, State, Table } from '../../ui/kit';
import { launch } from './deps';
import { deleteGraphs, reindexGraph } from './disk-actions';
import { GRAPH_COLUMNS, graphDetail } from './graph-columns';
import { graphKeys, type GraphActions } from './graph-keys';
import { graphLines, graphSummary, type GraphSummary } from './graph-lines';
import { toggled, type Mark, type Marks } from './marks';
import { measureInterval, readGraphs } from './reads';
import { useEvery } from './use-every';

export interface GraphsTabProps {
  readonly platform: string;
  readonly marks: Marks;
  readonly mark: Mark;
  readonly focused: boolean;
}

interface ListProps extends GraphsTabProps {
  readonly summary: GraphSummary;
  readonly reload: () => void;
}

function useGraphActions({ platform, mark, reload }: ListProps): GraphActions {
  const { link, dialogs } = useShell();
  const deps = { link, dialogs };
  const hooks = { mark, reload };
  const format = (bytes: number): string => formatDisk(bytes, platform);
  return {
    remove: (graphs, state) => launch(dialogs, deleteGraphs(deps, { graphs, state, format }, hooks)),
    reindex: (graph) => launch(dialogs, reindexGraph(deps, graph, hooks)),
  };
}

function Graphs(props: ListProps): ReactNode {
  const { summary, platform, marks, focused } = props;
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const [selected, setSelected] = useState<string>();
  const lines = graphLines(summary.graphs, { marks, open }, (bytes) => formatDisk(bytes, platform));
  const current = lines.find((line) => line.key === selected);
  useKeys(focused, graphKeys(current, summary.gone, useGraphActions(props)));
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`${summary.value} · ${summary.key}`} tone="text" />
      <Message text={summary.parts.map((part) => `${part.label} ${part.value} (${part.count})`).join(' · ')} />
      <Message text={summary.free} />
      <Table
        items={lines}
        keyOf={(line) => line.key}
        columns={GRAPH_COLUMNS}
        focused={focused}
        onSelect={(line) => setSelected(line.key)}
        onOpen={(line) => {
          if (line.kind === 'group') setOpen((was) => toggled(was, line.key));
        }}
      />
      <Message text={graphDetail(current)} />
    </box>
  );
}

export function GraphsTab(props: GraphsTabProps): ReactNode {
  const usage = useLoaded('processes:graphs', readGraphs);
  useEvery(measureInterval(usage.data?.measuring), usage.reload);
  return (
    <State of={usage}>
      {(data) => {
        const summary = graphSummary(data, props.marks, (bytes) => formatDisk(bytes, props.platform));
        return summary ? <Graphs {...props} summary={summary} reload={usage.reload} /> : <Message text={noGraphsText(data)} />;
      }}
    </State>
  );
}
