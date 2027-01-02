// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Measuring the disk again, and deleting or re-indexing code graphs.
import { deleteQuestion, notDeleted, type Graph, type GraphState, type GraphsDeleted } from '@axiboard/shared/graph-groups';
import { errorText, type ActionDeps } from './deps';
import type { Mark } from './marks';
import { readGraphs, readProjectDisk } from './reads';

export interface GraphHooks {
  readonly mark: Mark;
  /** Reads the graphs again. */
  readonly reload: () => unknown;
}

export interface GraphsAsked {
  /** Graphs of one state. */
  readonly graphs: readonly Graph[];
  readonly state: GraphState;
  /** Writes a size as the page does. */
  readonly format: (bytes: number) => string;
}

/** Deletes the graphs after a yes. Answers false when the user says no. */
export async function deleteGraphs({ link, dialogs }: ActionDeps, { graphs, state, format }: GraphsAsked, { mark, reload }: GraphHooks): Promise<boolean> {
  if (!(await dialogs.confirm({ ...deleteQuestion(graphs, state, format), yes: 'Delete', danger: true }))) return false;
  const names = graphs.map((graph) => graph.name);
  mark('deleting', names, true);
  const answer: GraphsDeleted = await link.request('delete-graphs', state, names).catch((error: unknown) => ({ ok: false as const, error: errorText(error) }));
  await reload();
  mark('deleting', names, false);
  const left = notDeleted(answer, names.length);
  if (left) dialogs.notice(`Not all of it was deleted: ${left}`, 'error');
  return true;
}

/** Indexes a project's folder again. */
export async function reindexGraph({ link, dialogs }: ActionDeps, { name }: Graph, { mark, reload }: GraphHooks): Promise<void> {
  mark('indexing', [name], true);
  const answer = await link.request('reindex-graph', name).catch((error: unknown) => ({ ok: false, error: errorText(error) }));
  await reload();
  mark('indexing', [name], false);
  if (!answer.ok) dialogs.notice(`Could not index the folder: ${String(answer.error)}`, 'error');
}

/** Has the computer measure the projects again, and the code graphs where it has them. */
export async function measureAgain({ link, dialogs }: ActionDeps, withGraphs: boolean): Promise<void> {
  // The graphs' own list says why they could not be read.
  const graphs = withGraphs ? [readGraphs(link, true).catch(() => null)] : [];
  try {
    await readProjectDisk(link, true);
  } catch (error) {
    dialogs.notice(`Could not measure the projects: ${errorText(error)}`, 'error');
  }
  await Promise.all(graphs);
}
