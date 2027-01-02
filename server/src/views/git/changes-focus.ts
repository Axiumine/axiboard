// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Changes view shows first: a file or the commit of what is staged, as another view asked, or the commit that
// was running when it was come back to.
import { isStaged } from '@axiboard/shared/git-staging';
import type { Repository } from '@axiboard/shared/remote/dto-git';
import { useEffect, useRef } from 'react';
import type { ViewTarget } from '../../ui/contract';
import type { ChangeRow } from './changes-rows';
import type { ChangesStore } from './changes-state';
import { askedComment, tookComment } from './scope';
import { useGitRunning } from './git-running';
import { takeOrder } from '../../ui/orders';

/** Once, when the rows are read. */
export function useFocusOn(focusOn: ViewTarget['focusOn'], rows: readonly ChangeRow[], state: ChangesStore): void {
  const done = useRef(false);
  useEffect(() => {
    if (done.current || !rows.length) return;
    done.current = true;
    const file = rows.find((row) => row.kind === 'file' && row.change.path === focusOn?.['file']);
    // The commit is an order of a button: Back to this view does not open it again.
    const staged = takeOrder(focusOn, 'commit') ? rows.find((row) => row.repo.changes?.some(isStaged)) : undefined;
    if (file) state.set({ selected: file.key });
    if (staged) state.set({ selected: staged.repo.path, side: 'right', panel: { kind: 'commit', folder: staged.repo.path } });
  });
}

/**
 * A commit that was running when the view was come back to: its panel, with its output and the way to stop it. Only of a
 * repository the view shows: one of another has no panel here, and the view would be left with no key.
 */
export function useRunningCommit(id: string, repos: readonly Repository[], state: ChangesStore): void {
  const running = useGitRunning(id);
  const looked = useRef(false);
  useEffect(() => {
    if (looked.current || !repos.length || running === null) return;
    looked.current = true;
    const folder = running.find((run) => run.actionId === 'commitStaged' && repos.some((repo) => repo.path === run.folder))?.folder;
    if (folder) state.set({ selected: folder, side: 'right', panel: { kind: 'commit', folder } });
  });
}

/** The file of a comment that was asked to be shown, with its lines and the cursor on the comment, once they are read. */
export function useShownComment(projectId: string, rows: readonly ChangeRow[], isRead: boolean, state: ChangesStore): void {
  useEffect(() => {
    const asked = askedComment(projectId);
    if (!isRead || !asked || asked.where === 'branch') return;
    tookComment(projectId);
    const key = `${asked.repo}\n${asked.where === 'staged' ? 'staged' : 'changes'}\n${asked.path}`;
    if (rows.some((row) => row.key === key)) state.set({ selected: key, side: 'right', panel: { kind: 'comment', key, open: asked.id } });
  });
}
