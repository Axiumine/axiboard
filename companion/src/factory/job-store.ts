// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCallback } from 'react';
import { create } from 'zustand';

// The job of a project's Factory tab that is open on its own screen. It lives here, not in the tab, so that a refresh of the tab
// keeps it, and the banner over a pull request (and the Timeline) can open a job from another screen.

type JobStore = {
  open: Record<string, string | null>;
  show: (projectId: string, jobId: string | null) => void;
};

export const useJobStore = create<JobStore>((set) => ({
  open: {},
  show: (projectId, jobId) => set((store) => (store.open[projectId] === jobId ? store : { open: { ...store.open, [projectId]: jobId } })),
}));

/** The job open in a project's Factory tab, and the way to open another or close it (null). */
export function useOpenJob(projectId: string): [string | null, (jobId: string | null) => void] {
  const id = useJobStore((store) => store.open[projectId] ?? null);
  const show = useJobStore((store) => store.show);
  return [id, useCallback((jobId: string | null) => show(projectId, jobId), [show, projectId])];
}
