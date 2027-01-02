// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { QueryClient } from '@tanstack/react-query';

import { atMostEvery } from '@axiboard/shared/at-most-every';
import { queryClient } from '@/remote/query';

/**
 * Read again every list a session shows in after a pin, rename, move or
 * archive from its sheet: the Sessions tab (get-projects) and the Projects
 * tab and project pages (get-project-tree, with or without the archived).
 */
export function refreshSessionLists(client: QueryClient = queryClient): Promise<unknown> {
  return Promise.all([client.invalidateQueries({ queryKey: ['projects'] }), client.invalidateQueries({ queryKey: ['project-tree'] })]);
}

/** How long the lists rest once read, while sessions write. */
export const LISTS_REST_MS = 10_000;

/**
 * The lists of sessions, projects and worktrees, read again after a change on the computer. A session that works
 * reports one every second, and each list comes whole: they are read at once, then once per rest. The open chat and
 * the marks of the sessions do not wait for them.
 */
export const listRefresh = atMostEvery({
  run: () => {
    void refreshSessionLists();
    // Worktree changes reach phones only through projects-changed (remote-worktrees.js).
    void queryClient.invalidateQueries({ queryKey: ['worktrees'] });
    // Who came from whom, and what came out, is read again while the session map is open.
    void queryClient.invalidateQueries({ queryKey: ['session-map'] });
  },
  restMs: LISTS_REST_MS,
  timers: { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (timer) => clearTimeout(timer) },
  onError: (err) => console.error('Could not read the lists again:', err),
});
