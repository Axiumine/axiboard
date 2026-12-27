// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect, useSyncExternalStore } from 'react';
import { Alert } from 'react-native';

import { holdReload } from '@/app-theme/holds';
import type { Project } from '@/projects/model';
import { queryClient } from '@/remote/query';
import { onComputerChange, request } from '@/store/connection';
import type { LayoutPort } from '@axiboard/shared/overview/edit-save';
import { EditStore } from '@axiboard/shared/overview/edit-store';
import type { OverviewLayoutDto } from '@axiboard/shared/remote/dto-overview';
import { failureText } from '../failure-text';
import { overviewLayoutKey } from '../keys';

// The Overviews being composed on this device, one for each project at most. They are kept here and not in a component: what
// was composed is still there when the screens are built again around it, as when a phone is unfolded or turned, and when the
// app comes back from the background. While one has something unsaved the app does not restart by itself (app-theme/holds.ts).

export type OpenEdit = {
  readonly store: EditStore;
  readonly project: Pick<Project, 'id' | 'name'>;
};

/** A call that fails answers with why: LayoutPort never rejects. */
async function answered<T>(ask: () => Promise<T>): Promise<T | { error: string }> {
  try {
    return await ask();
  } catch (error) {
    return { error: failureText(error) };
  }
}

export const layoutPort: LayoutPort = {
  read: (projectId) => answered(() => request('get-overview-layout', [projectId])),
  save: (projectId, layout, revision) => answered(() => request('save-overview-layout', [projectId, layout, revision])),
  reset: (projectId) => answered(() => request('reset-overview-layout', [projectId])),
};

const edits = new Map<string, { open: OpenEdit; stop: () => void }>();
/** The edits whose first question, for which projects they are, was answered. */
const entered = new WeakSet<EditStore>();
const listeners = new Set<() => void>();

const allEdits = (): OpenEdit[] => [...edits.values()].map(({ open }) => open);
export const unsavedEdits = (): OpenEdit[] => allEdits().filter(({ store }) => store.isUnsaved);

function tellListeners(): void {
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The edit of a project's Overview, while there is one. */
export const useOpenEdit = (projectId: string): OpenEdit | null => useSyncExternalStore(subscribe, () => edits.get(projectId)?.open ?? null);

const neverChanges = (): (() => void) => () => {};

/** Whether leaving this edit now would lose something. */
export const useIsUnsaved = (open: OpenEdit | null): boolean => useSyncExternalStore(open?.store.subscribe ?? neverChanges, () => open?.store.isUnsaved ?? false);

/** Holds the app from starting again by itself while the edit has something unsaved. Returns what ends it. */
function holdWhileUnsaved(store: EditStore): () => void {
  let release: (() => void) | null = null;
  const follow = (isUnsaved: boolean): void => {
    if (isUnsaved === (release !== null)) return;
    if (release) release();
    release = isUnsaved ? holdReload() : null;
  };
  const stop = store.subscribe(() => follow(store.isUnsaved));
  return () => {
    stop();
    follow(false);
  };
}

let followsComputer = false;

/** The same project is another one on another computer, or none; the user was asked before (store/switch-computer.ts). */
function followComputer(): void {
  if (followsComputer) return;
  followsComputer = true;
  onComputerChange(() => {
    for (const open of allEdits()) closeEdit(open);
  });
}

/** Starts composing what the project shows; the edit that is there, when there is one. */
export function openEdit({ id, name }: Project, answer: OverviewLayoutDto): void {
  if (edits.has(id)) return;
  followComputer();
  const store = new EditStore(id, answer, layoutPort);
  edits.set(id, { open: { store, project: { id, name } }, stop: holdWhileUnsaved(store) });
  tellListeners();
}

export function closeEdit({ store, project }: OpenEdit): void {
  const kept = edits.get(project.id);
  if (kept?.open.store !== store) return;
  kept.stop();
  edits.delete(project.id);
  tellListeners();
}

/** The project is gone, with what was composed for it. */
export function dropEdit(projectId: string): void {
  const kept = edits.get(projectId);
  if (kept) closeEdit(kept.open);
}

/** An edit with nothing in it goes with its page; the others wait there for the user. */
export function closeUnchanged(open: OpenEdit): void {
  if (!open.store.isUnsaved && !open.store.state().isSaving) closeEdit(open);
}

/** How long a page that went away has to come back: the screens are built again when a phone is unfolded. */
const GONE_MS = 1000;
/** How many pages show the Overview of each project. */
const pages = new Map<string, number>();

/** On a page that shows the project's Overview: an edit with nothing in it ends when the last of them is gone. */
export function useEditPage(projectId: string): void {
  useEffect(() => {
    const count = (by: number): number => (pages.get(projectId) ?? 0) + by;
    pages.set(projectId, count(1));
    return () => {
      pages.set(projectId, count(-1));
      setTimeout(() => {
        const open = edits.get(projectId)?.open;
        if (open && !pages.get(projectId)) closeUnchanged(open);
      }, GONE_MS);
    };
  }, [projectId]);
}

export const isEntered = ({ store }: OpenEdit): boolean => entered.has(store);
export const enter = ({ store }: OpenEdit): void => {
  entered.add(store);
};

/** From now on the project shows this one, which was just saved: at once, before it is read again. */
async function showLayout(projectId: string, answer: OverviewLayoutDto): Promise<void> {
  const queryKey = overviewLayoutKey(projectId);
  // One on its way may be from before the save.
  await queryClient.cancelQueries({ queryKey });
  queryClient.setQueryData(queryKey, answer);
  void queryClient.invalidateQueries({ queryKey: overviewLayoutKey(null) });
}

/** The edit is over with what the project shows from now on: it is on screen at once, and nothing jumps back. */
export async function closeWith(open: OpenEdit, shown: OverviewLayoutDto): Promise<void> {
  // It may have been closed while it was saved: another computer is in use.
  if (edits.get(open.project.id)?.open.store !== open.store) return;
  // The very one it began from says that nothing was written, and by now it may be an old one.
  if (shown !== open.store.state().edit.base) await showLayout(open.project.id, shown);
  closeEdit(open);
}

/** Saves what was composed and closes it; false when it was not saved, and the edit goes on with why (EditState). */
export async function saveAndClose(open: OpenEdit, save: () => Promise<OverviewLayoutDto | null> = () => open.store.save()): Promise<boolean> {
  const shown = await save();
  if (shown) await closeWith(open, shown);
  return shown !== null;
}

// “Edit overview”, from the project's menu or the button in the Overview.

/** How long the Overview has to come on screen, and to be read, after it was asked for. */
const COMES_MS = 10_000;

let wanted: { projectId: string; until: number } | null = null;

/** Asks for the edit of a project's Overview, which is on screen or on its way there. When it does not come in time, the user is told. */
export function askEdit(projectId: string): void {
  const wish = { projectId, until: Date.now() + COMES_MS };
  wanted = wish;
  tellListeners();
  if (wanted !== wish) return;
  setTimeout(() => {
    if (wanted !== wish) return;
    wanted = null;
    Alert.alert('Could not open the editor', 'Check the connection and try again.');
  }, COMES_MS);
}

/** Starts the edit of the project when it is asked for, or was a moment ago, once `answer` is what the computer has now. */
export function useAskedEdit(project: Project, answer: OverviewLayoutDto | null): void {
  useEffect(() => {
    if (!answer) return undefined;
    const check = (): void => {
      if (wanted?.projectId !== project.id || Date.now() >= wanted.until) return;
      wanted = null;
      openEdit(project, answer);
    };
    check();
    return subscribe(check);
  }, [project, answer]);
}
