// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The code graphs' card, over their list (GraphList.tsx): how much they take
// together, whose they are, and the button that frees what nothing uses.
import * as React from 'react';
import { bytesOf, countOf, groupGraphs } from '../../../../shared/src/graph-groups';
import type { Graph, GraphState, GraphUsage } from '../../../../shared/src/graph-groups';
import type { GraphsSnapshot } from './graph-store';

export type GraphActions = {
  format: (bytes: number) => string;
  remove: (graphs: Graph[], state: GraphState) => void;
};

const PARTS: { state: GraphState; label: string }[] = [
  { state: 'project', label: 'In your projects' },
  { state: 'loose', label: 'Not in a project' },
  { state: 'gone', label: 'Folder gone' },
];

/** Why there are no graphs to show. */
function emptyText(usage: GraphUsage | null): string {
  if (usage?.graphs) return 'There are no code graphs on this computer.';
  if (usage?.error?.code === 'cbm-missing') return "codebase-memory-mcp is not installed, so there are no code graphs. A project's Node Knowledge tab can download it.";
  if (usage?.error) return `Could not read the code graphs: ${usage.error.message}`;
  return 'Measuring the code graphs…';
}

/** One bar split by whose the graphs are, with its legend. */
function Split({ graphs, format }: Readonly<{ graphs: Graph[]; format: GraphActions['format'] }>): React.ReactElement {
  const { bytes } = groupGraphs(graphs);
  const parts = PARTS.map((part) => ({ ...part, size: format(bytes[part.state]), bytes: bytes[part.state], count: graphs.filter((graph) => graph.state === part.state).length })).filter((part) => part.count);
  return (
    <>
      <div className="pm-split" role="img" aria-label={parts.map((part) => `${part.label} ${part.size}`).join(', ')}>
        {parts.map((part) => (
          <span key={part.state} className={`pm-graphs-${part.state}`} style={{ flexGrow: part.bytes }} title={`${part.label}: ${part.size}`}></span>
        ))}
      </div>
      <ul className="pm-legend pm-split-legend">
        {parts.map((part) => (
          <li key={part.state} className="pm-legend-row">
            <span className={`pm-dot pm-graphs-${part.state}`}></span>
            <span className="pm-legend-name">
              {part.label}
              <span className="pm-legend-note">{countOf(part.count)}</span>
            </span>
            <span className="pm-legend-value">{part.size}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

function FreeButton({ graphs, snap, actions }: Readonly<{ graphs: Graph[]; snap: GraphsSnapshot; actions: GraphActions }>): React.ReactElement {
  const gone = groupGraphs(graphs).review.find((group) => group.state === 'gone');
  if (!gone) return <div className="pm-card-hint">Nothing to clean up</div>;
  const busy = gone.graphs.some((graph) => snap.deleting.has(graph.name));
  return (
    <button
      type="button"
      className="pm-btn pm-btn-free"
      disabled={busy}
      onClick={() => {
        actions.remove(gone.graphs, 'gone');
      }}
    >
      {busy ? 'Deleting…' : `Free ${actions.format(gone.bytes)}…`}
    </button>
  );
}

export function GraphSummary({ snap, actions, action }: Readonly<{ snap: GraphsSnapshot; actions: GraphActions; action: React.ReactNode }>): React.ReactElement {
  const graphs = snap.usage?.graphs ?? [];
  return (
    <section className="pm-card pm-card-graphs" aria-label="Code graphs">
      {action}
      <div className="pm-card-label">Code graphs</div>
      {graphs.length ? (
        <>
          <div className="pm-card-value">{actions.format(bytesOf(graphs))}</div>
          <div className="pm-card-key">{`${countOf(graphs.length)} of codebase-memory-mcp, for every agent on this computer`}</div>
          <Split graphs={graphs} format={actions.format} />
          <FreeButton graphs={graphs} snap={snap} actions={actions} />
        </>
      ) : (
        <div className="pm-card-hint">{emptyText(snap.usage)}</div>
      )}
    </section>
  );
}
