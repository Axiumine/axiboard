// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The code graphs the Task Manager shows: the last answer of get-graph-usage, the
// groups that are open, and the deletes and re-indexes under way. The
// controller asks for the graphs with its refreshes and draws what snapshot()
// gives.
import { alertOnTarget, confirmOnTarget } from '../../ui/overlay-target';
import { bytesOf, graphTitle } from './graph-model';
import type { Graph, GraphState, GraphUsage, GraphsDeleted } from './types';

export type GraphsSnapshot = {
  usage: GraphUsage | null;
  open: ReadonlySet<string>;
  /** The names of the graphs being deleted. */
  deleting: ReadonlySet<string>;
  /** The names of the graphs whose folder is being indexed again. */
  indexing: ReadonlySet<string>;
};

interface GraphsApi {
  getGraphUsage(force: boolean): Promise<GraphUsage>;
  deleteGraphs(state: GraphState, names: string[]): Promise<GraphsDeleted>;
  reindexGraph(name: string): Promise<{ ok: boolean; error?: string }>;
}

const api = (): GraphsApi => (window as unknown as { api: GraphsApi }).api;

/** What a delete means for the folders of the graphs. */
const AFTER: Record<GraphState, { one: string; more: string }> = {
  gone: { one: 'Its folder is no longer on this computer, so nothing uses it.', more: 'Their folders are no longer on this computer, so nothing uses them.' },
  loose: { one: 'It comes back when the folder is indexed again.', more: 'Each one comes back when its folder is indexed again.' },
  project: { one: 'Until the folder is indexed again, agents work without it.', more: 'Until the folders are indexed again, agents work without them.' },
};
const WHAT_GOES = 'The index goes, with any architecture decisions (ADR) saved in it. Your files are not touched.';

/** What a delete could not do, one line per graph; '' when it did everything. */
function leftOver(answer: GraphsDeleted, asked: number): string {
  if (!answer.ok) return answer.error;
  const lines = [
    ...answer.failed.map(({ name, error }) => `${name}: ${error}`),
    ...answer.skipped.map(name => `${name}: it changed in the meantime`),
  ];
  return lines.length ? `${String(lines.length)} of ${String(asked)} code graphs could not be deleted.\n\n${lines.join('\n')}` : '';
}

/** An api call's answer, or its failure as one. */
const orError = <T>(call: Promise<T>): Promise<T | { ok: false; error: string }> =>
  call.catch((err: unknown) => ({ ok: false as const, error: (err as Error).message }));

export class GraphStore {
  private usage: GraphUsage | null = null;
  private readonly open = new Set<string>();
  private readonly deleting = new Set<string>();
  private readonly indexing = new Set<string>();

  private readonly draw: () => void;

  constructor(draw: () => void) {
    this.draw = draw;
  }

  snapshot(): GraphsSnapshot {
    return { usage: this.usage, open: new Set(this.open), deleting: new Set(this.deleting), indexing: new Set(this.indexing) };
  }

  /** The graphs as main has them now; an answer that does not come leaves the last one. */
  async load(force = false): Promise<void> {
    this.usage = await api().getGraphUsage(force).catch(() => this.usage);
  }

  toggle(key: string): void {
    if (!this.open.delete(key)) this.open.add(key);
    this.draw();
  }

  /** Delete graphs of one state, after a yes. `format` writes a size as the page does. */
  async remove(graphs: readonly Graph[], state: GraphState, format: (bytes: number) => string): Promise<void> {
    const [first, ...others] = graphs.map(graphTitle);
    const what = others.length ? `${String(graphs.length)} code graphs` : `the code graph of “${first}”`;
    if (!confirmOnTarget(`Delete ${what} and free ${format(bytesOf(graphs))}?\n\n${AFTER[state][others.length ? 'more' : 'one']}\n\n${WHAT_GOES}`)) return;
    const names = graphs.map(graph => graph.name);
    const answer = await this.during(this.deleting, names, () => orError(api().deleteGraphs(state, names)));
    const left = leftOver(answer, names.length);
    if (left) alertOnTarget(left);
  }

  /** Index a project's folder again. */
  async reindex({ name }: Graph): Promise<void> {
    const answer = await this.during(this.indexing, [name], () => orError(api().reindexGraph(name)));
    if (!answer.ok) alertOnTarget(answer.error);
  }

  /** Run `work` with the names in `busy`, then show the graphs as they are after it. */
  private async during<T>(busy: Set<string>, names: string[], work: () => Promise<T>): Promise<T> {
    for (const name of names) busy.add(name);
    this.draw();
    const answer = await work();
    await this.load();
    for (const name of names) busy.delete(name);
    this.draw();
    return answer;
  }
}
