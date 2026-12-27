// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The code graphs the Task Manager shows: the last answer of get-graph-usage, the
// groups that are open, and the deletes and re-indexes under way. The
// controller asks for the graphs with its refreshes and draws what snapshot()
// gives.
import { saidBy } from '../../../common/unknown-values';
import { alertOnTarget, confirmOnTarget } from '../../ui/overlay-target';
import { deleteQuestion, notDeleted } from '../../../../shared/src/graph-groups';
import type { Graph, GraphState, GraphUsage, GraphsDeleted } from '../../../../shared/src/graph-groups';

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

const api = (): GraphsApi => window.api;

/** An api call's answer, or its failure as one. */
const orError = <T>(call: Promise<T>): Promise<T | { ok: false; error: string }> => call.catch((err: unknown) => ({ ok: false as const, error: saidBy(err) }));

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
    this.usage = await api()
      .getGraphUsage(force)
      .catch(() => this.usage);
  }

  toggle(key: string): void {
    if (!this.open.delete(key)) this.open.add(key);
    this.draw();
  }

  /** Delete graphs of one state, after a yes. `format` writes a size as the page does. */
  async remove(graphs: readonly Graph[], state: GraphState, format: (bytes: number) => string): Promise<void> {
    const { title, text } = deleteQuestion(graphs, state, format);
    if (!confirmOnTarget(`${title}\n\n${text}`)) return;
    const names = graphs.map((graph) => graph.name);
    const answer = await this.during(this.deleting, names, () => orError(api().deleteGraphs(state, names)));
    const left = notDeleted(answer, names.length);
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
