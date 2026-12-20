// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCallback } from 'react';
import { create } from 'zustand';

import type { Form } from '@axiboard/shared/factory-settings-draft';
import type { FactoryView } from './run-model';

// What a project's Factory tab keeps: the job that is open on its own screen, the view of its bar and the settings form being edited.
// It lives here, not in the tab, so that a refresh of the tab keeps it, the banner over a pull request (and the Timeline) can open a
// job from another screen, and a connection that drops, which takes the tab away until it is back, leaves the user's edit where it was.

type JobStore = {
  open: Record<string, string | null>;
  show: (projectId: string, jobId: string | null) => void;
  forms: Record<string, Form | null>;
  edit: (projectId: string, form: Form | null) => void;
  views: Record<string, FactoryView>;
  view: (projectId: string, view: FactoryView) => void;
};

export const useJobStore = create<JobStore>((set) => ({
  open: {},
  show: (projectId, jobId) => set((store) => (store.open[projectId] === jobId ? store : { open: { ...store.open, [projectId]: jobId } })),
  forms: {},
  edit: (projectId, form) => set((store) => ({ forms: { ...store.forms, [projectId]: form } })),
  views: {},
  view: (projectId, view) => set((store) => ({ views: { ...store.views, [projectId]: view } })),
}));

/** The settings form being edited in a project's Factory tab (null when none is), and the way to change it. */
export function useFormDraft(projectId: string): [Form | null, (form: Form | null) => void] {
  const form = useJobStore((store) => store.forms[projectId] ?? null);
  const edit = useJobStore((store) => store.edit);
  return [form, useCallback((next: Form | null) => edit(projectId, next), [edit, projectId])];
}

/** The view of the bar the project's Factory tab is on (Jobs when none was chosen), and the way to choose another. */
export function useFactoryView(projectId: string): [FactoryView, (view: FactoryView) => void] {
  const view = useJobStore((store) => store.views[projectId] ?? 'jobs');
  const choose = useJobStore((store) => store.view);
  return [view, useCallback((next: FactoryView) => choose(projectId, next), [choose, projectId])];
}

/** The job open in a project's Factory tab, and the way to open another or close it (null). */
export function useOpenJob(projectId: string): [string | null, (jobId: string | null) => void] {
  const id = useJobStore((store) => store.open[projectId] ?? null);
  const show = useJobStore((store) => store.show);
  return [id, useCallback((jobId: string | null) => show(projectId, jobId), [show, projectId])];
}
