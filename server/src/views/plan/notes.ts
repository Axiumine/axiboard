// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Plan and Todos tabs say over their list and keep while they are away, as the desktop's page keeps it: the
// sessions that still write the plan's old files, and the last deletion of each tab, which undo brings back.
import { fieldsOf } from '../../../../src/common/unknown-values';
import type { Link } from '../../link/link';
import { useEngineEvent, useShell } from '../../ui/hooks';
import { createStore, type Store } from '../../ui/store';

export interface Writer {
  readonly file: string;
  readonly sessionId: string | null;
}

export interface Deleted {
  readonly id: string;
  readonly text: string;
}

interface PlanNotes {
  /** By project id. */
  readonly writers: Readonly<Record<string, readonly Writer[]>>;
  /** By project id and tab (deletedKey). */
  readonly deleted: Readonly<Record<string, Deleted | null>>;
}

export const deletedKey = (projectId: string, part: string): string => `${projectId}:${part}`;

const STORES = new WeakMap<Link, Store<PlanNotes>>();

export function notesOf(link: Link): Store<PlanNotes> {
  const made = STORES.get(link);
  if (made) return made;
  const store = createStore<PlanNotes>({ writers: {}, deleted: {} });
  STORES.set(link, store);
  return store;
}

export const setDeleted = (store: Store<PlanNotes>, key: string, deleted: Deleted | null): void => store.set((was) => ({ ...was, deleted: { ...was.deleted, [key]: deleted } }));

export const dropWriters = (store: Store<PlanNotes>, projectId: string): void => store.set((was) => ({ ...was, writers: { ...was.writers, [projectId]: [] } }));

/** The same session and file are named once. */
function addWriter(store: Store<PlanNotes>, projectId: string, writer: Writer): void {
  store.set((was) => {
    const named = was.writers[projectId] ?? [];
    if (named.some((one) => one.file === writer.file && one.sessionId === writer.sessionId)) return was;
    return { ...was, writers: { ...was.writers, [projectId]: [...named, writer] } };
  });
}

/** Hears of a session that wrote an old file, whatever view is on screen: the engine says it once. */
export function PlanFront(): null {
  const { link } = useShell();
  useEngineEvent(({ event, args }) => {
    if (event !== 'project-plan-straggler') return;
    const [projectId, said] = args;
    const { file, sessionId } = fieldsOf(said);
    if (typeof projectId !== 'string') return;
    addWriter(notesOf(link), projectId, { file: typeof file === 'string' ? file : 'a plan file', sessionId: typeof sessionId === 'string' ? sessionId : null });
  });
  return null;
}
