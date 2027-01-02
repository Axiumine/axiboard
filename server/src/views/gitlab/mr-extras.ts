// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What stands over a merge request's page when there is something to say: it has conflicts, other open ones change the
// same files. With what each offers.
import type { MergeRequestHead } from '@axiboard/shared/remote/dto-gitlab';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { Overlaps } from '../../../../src/common/pr-overlap';
import { useShell } from '../../ui/hooks';
import { startResolving, type Conflicted } from '../forges/conflict-state';
import { overlapLine, useOverlap } from '../forges/overlap';
import { conflictsExtra, overlapExtra, type PageExtra } from '../forges/page-extras';

export interface MrExtraPlaces {
  readonly conflicts: (asked: Conflicted) => void;
  readonly overlap: (found: Overlaps) => void;
}

/** `project` is the host and the project's path with a space between them, as GitLab's answer names them. */
export function useMrExtras(ref: RepoRef, head: MergeRequestHead, project: string, places: MrExtraPlaces): readonly PageExtra[] {
  const shell = useShell();
  const found = useOverlap({ ref, forge: 'gitlab', number: head.iid, open: head.state === 'opened' });
  const extras: PageExtra[] = [];
  if (head.state === 'opened' && head.hasConflicts) {
    const asked: Conflicted = { ref, forge: 'gitlab', number: head.iid, base: head.targetBranch, branch: head.sourceBranch, head: head.sha, project };
    extras.push(
      conflictsExtra(
        head.targetBranch,
        () => places.conflicts(asked),
        () => startResolving(shell, asked),
      ),
    );
  }
  if (found) extras.push(overlapExtra(overlapLine(found, 'gitlab'), 'Merge requests changing the same files', () => places.overlap(found)));
  return extras;
}
