// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The code graphs of the Task Manager, one row per group (graph-groups.ts) that
// opens on its graphs: first what to review, then each project with a bar
// against the largest one.
import * as React from 'react';
import { CHEVRON } from './chevron';
import { countOf, graphTitle, groupGraphs, indexedTwice } from '../../../../shared/src/graph-groups';
import type { Graph, GraphGroup } from '../../../../shared/src/graph-groups';
import type { GraphsSnapshot } from './graph-store';
import type { GraphActions } from './GraphSummary';

export type GraphListActions = GraphActions & {
  toggle: (key: string) => void;
  reindex: (graph: Graph) => void;
};

type ListProps = Readonly<{ snap: GraphsSnapshot; actions: GraphListActions }>;

function GraphRow({ graph, twice, snap, actions }: ListProps & Readonly<{ graph: Graph; twice: boolean }>): React.ReactElement {
  const title = graphTitle(graph);
  const indexing = snap.indexing.has(graph.name);
  const deleting = snap.deleting.has(graph.name);
  return (
    <div className="pm-graph-row pm-graph-nobar pm-graph-one">
      <div className="pm-graph-name">
        <div className="pm-graph-title">
          {title}
          {twice ? (
            <span className="pm-legend-tag" title="codebase-memory-mcp has two graphs of this folder">
              Indexed twice
            </span>
          ) : null}
        </div>
        <div className="pm-graph-note" title={graph.path}>
          {graph.path}
        </div>
      </div>
      <span className="pm-num">{actions.format(graph.bytes)}</span>
      <span className="pm-graph-count"></span>
      <span className="pm-actions">
        {graph.folder ? (
          <button
            type="button"
            className="pm-btn pm-btn-small pm-btn-ghost"
            aria-label={`Re-index ${title}`}
            disabled={indexing || deleting}
            onClick={() => {
              actions.reindex(graph);
            }}
          >
            {indexing ? 'Indexing…' : 'Re-index'}
          </button>
        ) : null}
        <button
          type="button"
          className="pm-btn pm-btn-small pm-btn-ghost"
          aria-label={`Delete ${title}`}
          disabled={indexing || deleting}
          onClick={() => {
            actions.remove([graph], graph.state);
          }}
        >
          {deleting ? 'Deleting…' : 'Delete'}
        </button>
      </span>
    </div>
  );
}

/** The button of a group to review: every graph in it at once. */
function deleteAllButton(group: GraphGroup, busy: boolean, actions: GraphListActions): React.ReactElement {
  return (
    <button
      type="button"
      className="pm-btn pm-btn-small pm-btn-ghost"
      aria-label={`Delete all: ${group.title}`}
      disabled={busy}
      onClick={() => {
        actions.remove(group.graphs, group.state);
      }}
    >
      Delete all…
    </button>
  );
}

function GroupRow({ group, share, twice, snap, actions }: ListProps & Readonly<{ group: GraphGroup; share: number | null; twice: Set<string> }>): React.ReactElement {
  const open = snap.open.has(group.key);
  const busy = group.graphs.some((graph) => snap.deleting.has(graph.name));
  return (
    <div className="pm-graph-group">
      <div className={`pm-graph-row${share === null ? ' pm-graph-nobar' : ''}`}>
        <button
          type="button"
          className="pm-graph-toggle"
          aria-expanded={open}
          onClick={() => {
            actions.toggle(group.key);
          }}
        >
          <span className={`pm-legend-chevron${open ? ' open' : ''}`} dangerouslySetInnerHTML={{ __html: CHEVRON }}></span>
          <span className="pm-graph-name">
            <span className="pm-graph-title">{group.title}</span>
            <span className="pm-graph-note">{group.note}</span>
          </span>
        </button>
        {share === null ? null : (
          <div className="pm-bar">
            <span className="pm-graphs-project" style={{ width: `${(share * 100).toFixed(1)}%` }}></span>
          </div>
        )}
        <span className="pm-num">{actions.format(group.bytes)}</span>
        <span className="pm-num pm-graph-count">{countOf(group.graphs.length)}</span>
        <span className="pm-actions">{share === null ? deleteAllButton(group, busy, actions) : null}</span>
      </div>
      {open ? (
        <div className="pm-graph-kids">
          {group.graphs.map((graph) => (
            <GraphRow key={graph.name} graph={graph} twice={twice.has(graph.path)} snap={snap} actions={actions} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function GraphList({ snap, actions }: ListProps): React.ReactElement | null {
  const graphs = snap.usage?.graphs ?? [];
  if (!graphs.length) return null;
  const { review, projects } = groupGraphs(graphs);
  const twice = indexedTwice(graphs);
  const most = Math.max(1, ...projects.map((group) => group.bytes));
  return (
    <section className="pm-table pm-graphs" aria-label="Code graphs by project">
      {review.length ? <h3 className="pm-graphs-head">To review</h3> : null}
      {review.map((group) => (
        <GroupRow key={group.key} group={group} share={null} twice={twice} snap={snap} actions={actions} />
      ))}
      {projects.length ? <h3 className="pm-graphs-head">Projects</h3> : null}
      {projects.map((group) => (
        <GroupRow key={group.key} group={group} share={group.bytes / most} twice={twice} snap={snap} actions={actions} />
      ))}
    </section>
  );
}
