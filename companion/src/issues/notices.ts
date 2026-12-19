// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { create } from 'zustand';

/** What a change did or is doing, as a line over the pages of a project. */
export type Notice = { kind: 'busy' | 'ok' | 'error'; text: string };

/** How long a line that says something was done stays over the pages of the project. */
export const NOTICE_MS = 6000;

/** The notices of one service's pages, one line for each project. */
export function projectNotices() {
  const useNotices = create<{ byProject: Record<string, Notice | null> }>(() => ({ byProject: {} }));

  function setNotice(projectId: string, notice: Notice | null) {
    useNotices.setState((state) => ({ byProject: { ...state.byProject, [projectId]: notice } }));
    // The line is the project's, not a page's: left alone, "Merged." would still be over the next issue. A failure stays until closed.
    if (notice?.kind === 'ok') {
      setTimeout(() => {
        if (useNotices.getState().byProject[projectId] === notice) setNotice(projectId, null);
      }, NOTICE_MS);
    }
  }

  function useNotice(projectId: string): Notice | null {
    return useNotices((s) => s.byProject[projectId] ?? null);
  }

  return { useNotices, useNotice, setNotice };
}
