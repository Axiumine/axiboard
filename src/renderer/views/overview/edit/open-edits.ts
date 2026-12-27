// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Overviews being composed in this window, one for each project at most. They are kept here and not in a component: what
// was composed is still there when the page of the project was drawn away around it. The main process is told while one has
// something unsaved, to ask before the window closes (src/main/app/unsaved-overviews.ts).
import { useSyncExternalStore } from 'react';
import type { LayoutPort } from '../../../../../shared/src/overview/edit-save';
import { EditStore } from '../../../../../shared/src/overview/edit-store';
import type { OverviewLayoutDto } from '../../../../../shared/src/remote/dto-overview';
import { textIn } from '../../../../common/unknown-values';
import { optionalApi } from '../../../state/optional-api';
import type { PProject } from '../../projects/types';
import { showLayout } from '../use-layout';

export interface OpenEdit {
  readonly store: EditStore;
  readonly project: Pick<PProject, 'id' | 'name'>;
}

/** A call that fails answers with why: LayoutPort never rejects. */
async function answered<T>(ask: () => Promise<T>): Promise<T | { error: string }> {
  try {
    return await ask();
  } catch (error) {
    return { error: textIn(error) };
  }
}

export const layoutPort: LayoutPort = {
  read: (projectId) => answered(() => window.api.getOverviewLayout(projectId)),
  save: (projectId, layout, revision) => answered(() => window.api.saveOverviewLayout(projectId, layout, revision)),
  reset: (projectId) => answered(() => window.api.resetOverviewLayout(projectId)),
};

const edits = new Map<string, { open: OpenEdit; stop: () => void }>();
/** The edits whose first question, for which projects they are, was answered. */
const entered = new WeakSet<EditStore>();
const listeners = new Set<() => void>();
let isAnyUnsaved = false;

export const unsavedEdits = (): OpenEdit[] => [...edits.values()].map(({ open }) => open).filter(({ store }) => store.isUnsaved);

/** The page is loaded again: the main process asks, as this one cannot (unsaved-close.ts). */
const holdPage = (event: BeforeUnloadEvent): void => {
  event.preventDefault();
};

function tellUnsaved(): void {
  const isUnsaved = unsavedEdits().length > 0;
  if (isUnsaved === isAnyUnsaved) return;
  isAnyUnsaved = isUnsaved;
  if (isUnsaved) window.addEventListener('beforeunload', holdPage);
  else window.removeEventListener('beforeunload', holdPage);
  optionalApi()?.setOverviewUnsaved?.(isUnsaved);
}

function tellListeners(): void {
  for (const listener of [...listeners]) listener();
  tellUnsaved();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The edit of a project's Overview, while there is one. */
export const useOpenEdit = (projectId: string): OpenEdit | null => useSyncExternalStore(subscribe, () => edits.get(projectId)?.open ?? null);

/** Whether a project's Overview is being composed in this window. */
export const isComposed = (projectId: string): boolean => edits.has(projectId);

/** Starts composing what the project shows; the edit that is there, when there is one. */
export function openEdit({ id, name }: PProject, answer: OverviewLayoutDto): void {
  if (edits.has(id)) return;
  const store = new EditStore(id, answer, layoutPort);
  edits.set(id, { open: { store, project: { id, name } }, stop: store.subscribe(tellUnsaved) });
  tellListeners();
}

export function closeEdit({ store, project }: OpenEdit): void {
  const kept = edits.get(project.id);
  if (kept?.open.store !== store) return;
  kept.stop();
  edits.delete(project.id);
  tellListeners();
}

/** Gives up what is composed for a project. */
export function dropEdit(projectId: string): void {
  const kept = edits.get(projectId);
  if (kept) closeEdit(kept.open);
}

/** The page of the Overview went away: an edit with nothing in it goes too, the others wait there for the user. */
export function closeUnchanged(): void {
  for (const { open } of [...edits.values()]) if (!open.store.isUnsaved && !open.store.state().isSaving) closeEdit(open);
}

export const isEntered = ({ store }: OpenEdit): boolean => entered.has(store);
export const enter = ({ store }: OpenEdit): void => {
  entered.add(store);
};

/** The edit is over with what the project shows from now on: it is on screen at once, and nothing jumps back. */
export function closeWith(open: OpenEdit, shown: OverviewLayoutDto): void {
  // The very one it began from says that nothing was written, and by now it may be an old one.
  if (shown !== open.store.state().edit.base) showLayout(open.project.id, shown);
  closeEdit(open);
}

/** Saves what was composed and closes it; false when it was not saved, and the edit goes on with why (EditState). */
export async function saveAndClose(open: OpenEdit, save: () => Promise<OverviewLayoutDto | null> = () => open.store.save()): Promise<boolean> {
  const shown = await save();
  if (shown) closeWith(open, shown);
  return shown !== null;
}

// --- “Edit overview” from the keyboard or the command palette ---

/** How long the Overview has to come on screen after it was asked for. */
const COMES_MS = 10_000;

let wanted: { projectId: string; until: number } | null = null;

/** Asks for the edit of a project's Overview, which is on screen or on its way there. */
export function askEdit(projectId: string): void {
  wanted = { projectId, until: Date.now() + COMES_MS };
  tellListeners();
}

/** Calls `start` when the edit of this project is asked for, or was a moment ago. Returns what stops it. */
export function whenEditAsked(projectId: string, start: () => void): () => void {
  const check = (): void => {
    if (wanted?.projectId !== projectId) return;
    const isInTime = Date.now() < wanted.until;
    wanted = null;
    if (isInTime) start();
  };
  check();
  return subscribe(check);
}
