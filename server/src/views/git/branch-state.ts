// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the Branch side of the Changes is: the files as they were listed, the row under the cursor, which side has the
// keyboard and what the right side shows.
import type { Repository } from '@axiboard/shared/remote/dto-git';
import { useEffect, useState } from 'react';
import type { BranchChanges } from '../../../../src/common/ipc/branch-diff-api';
import type { Link } from '../../link/link';
import { useLoaded, type Loaded } from '../../ui/hooks';
import { branchRows, type BranchRow } from './branch-rows';
import type { OpenAt } from './comment-state';
import { useFolderChanges } from './repos';
import { askedComment, tookComment } from './scope';
import { useSlowLook } from './slow-look';

/** The files that differ from the base, read again when the repository changes. */
function useListing(projectId: string, repo: string): Loaded<BranchChanges> {
  const read = async (link: Link): Promise<BranchChanges> => {
    const answer = await link.computer('get-branch-changes', projectId, repo);
    if ('error' in answer) throw new Error(answer.error);
    return answer;
  };
  const loaded = useLoaded(`branch-changes:${projectId}\n${repo}`, read);
  useFolderChanges([repo], loaded.reload);
  useSlowLook(loaded, read);
  return loaded;
}

export interface BranchPlace {
  readonly side: 'left' | 'right';
  readonly selected: string | null;
  /** The key of the file whose lines are commented, null while the diff is shown. */
  readonly commenting: { readonly key: string; readonly open?: OpenAt | undefined } | null;
}

/** Goes to the comment that was asked to be shown, once the files are listed. */
function useAsked(projectId: string, repo: string, listing: BranchChanges | undefined, set: (change: Partial<BranchPlace>) => void): void {
  useEffect(() => {
    const asked = askedComment(projectId);
    if (!listing || asked?.where !== 'branch' || asked.repo !== repo) return;
    tookComment(projectId);
    if (listing.changes.some((one) => one.path === asked.path)) set({ selected: asked.path, side: 'right', commenting: { key: asked.path, open: asked.id } });
  });
}

export function useBranchState(projectId: string, { path }: Repository) {
  const loaded = useListing(projectId, path);
  // What could not be read again says so, and is not taken for the branch as it is.
  const listing = loaded.error === null ? loaded.data : undefined;
  const [tree, setTree] = useState(false);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [place, setPlace] = useState<BranchPlace>({ side: 'left', selected: null, commenting: null });
  const set = (change: Partial<BranchPlace>): void => setPlace((was) => ({ ...was, ...change }));
  useAsked(projectId, path, listing, set);
  const rows = listing ? branchRows(listing.changes, { tree, collapsed }) : [];
  const row = rows.find((one) => one.key === place.selected) ?? rows[0];
  return {
    ...place,
    set,
    loaded,
    listing,
    rows,
    row,
    file: row?.kind === 'file' ? row : undefined,
    toggleTree: (): void => setTree((was) => !was),
    /** Enter: a folder opens or closes, a file gives its diff the keyboard. */
    open: (one: BranchRow): void => {
      if (one.kind === 'file') set({ side: 'right' });
      else setCollapsed((was) => new Set(was.has(one.path) ? [...was].filter((path) => path !== one.path) : [...was, one.path]));
    },
    /** To another row: the diff again, unless it is the file being commented. */
    select: (key: string): void => setPlace((was) => ({ ...was, selected: key, commenting: was.commenting?.key === key ? was.commenting : null })),
    /** The file `by` files away in the list, around it. */
    away: (by: 1 | -1): void => {
      const files = rows.filter((one) => one.kind === 'file');
      const next = files.at((files.findIndex((one) => one.key === row?.key) + by) % files.length);
      if (next) set({ selected: next.key });
    },
  };
}

export type BranchState = ReturnType<typeof useBranchState>;
