// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert } from 'react-native';

import { deleteQuestion, notDeleted, type Graph, type GraphState, type GraphsDeleted } from '@axiboard/shared/graph-groups';
import { queryClient } from '@/remote/query';
import { request, useCapability, useConnection } from '@/store/connection';

const KEY = ['graph-usage'];
const GRAPHS_MS = 10000;
const MEASURING_MS = 3000;
// The computer deletes the graphs one by one, and an index of a big folder takes minutes.
const DELETE_TIMEOUT_MS = 5 * 60 * 1000;
const INDEX_TIMEOUT_MS = 30 * 60 * 1000;

const NONE: ReadonlySet<string> = new Set();
const without = (set: ReadonlySet<string>, names: string[]) => new Set([...set].filter((name) => !names.includes(name)));
const toggled = (set: ReadonlySet<string>, key: string) => (set.has(key) ? without(set, [key]) : new Set([...set, key]));

/** The code graphs of the computer, read again while `shown`, with the deletes and re-indexes under way. */
export function useCodeGraphs(shown: boolean) {
  const online = useConnection((s) => s.status.state === 'online');
  const supported = useCapability('get-graph-usage');
  const usage = useQuery({
    queryKey: KEY,
    queryFn: () => request('get-graph-usage', [], { timeoutMs: 20000 }),
    enabled: online && supported,
    refetchOnMount: 'always',
    refetchInterval: (query) => (shown ? (query.state.data?.measuring ? MEASURING_MS : GRAPHS_MS) : false),
    meta: { quiet: true },
  });
  const [deleting, setDeleting] = useState(NONE);
  const [indexing, setIndexing] = useState(NONE);
  // The groups that are open, kept here so they stay when the list moves on the page.
  const [open, setOpen] = useState(NONE);

  const runDelete = async (names: string[], state: GraphState) => {
    setDeleting((old) => new Set([...old, ...names]));
    const answer: GraphsDeleted = await request('delete-graphs', [state, names], { timeoutMs: DELETE_TIMEOUT_MS }).catch((err: Error) => ({ ok: false as const, error: err.message }));
    await usage.refetch();
    setDeleting((old) => without(old, names));
    const left = notDeleted(answer, names.length);
    if (left) Alert.alert('Not all of it was deleted', left);
  };

  /** Deletes graphs of one state, after a yes. `format` writes a size as the page does. */
  const remove = (graphs: readonly Graph[], state: GraphState, format: (bytes: number) => string) => {
    const { title, text } = deleteQuestion(graphs, state, format);
    Alert.alert(title, text, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void runDelete(
            graphs.map((graph) => graph.name),
            state,
          );
        },
      },
    ]);
  };

  /** Indexes a project's folder again. */
  const reindex = async ({ name }: Graph) => {
    setIndexing((old) => new Set([...old, name]));
    const answer = await request('reindex-graph', [name], { timeoutMs: INDEX_TIMEOUT_MS }).catch((err: Error) => ({ ok: false, error: err.message }));
    await usage.refetch();
    setIndexing((old) => without(old, [name]));
    if (!answer.ok) Alert.alert('Could not index the folder', answer.error);
  };

  /** Has the computer measure the graphs again. */
  const measure = async () => {
    const again = await request('get-graph-usage', [true], { timeoutMs: 20000 }).catch(() => null);
    if (again) queryClient.setQueryData(KEY, again);
  };

  return {
    supported,
    usage: usage.data ?? null,
    error: usage.error,
    deleting,
    indexing,
    remove,
    reindex,
    measure,
    refetch: usage.refetch,
    open,
    toggle: (group: string) => setOpen((old) => toggled(old, group)),
  };
}

export type CodeGraphs = ReturnType<typeof useCodeGraphs>;
