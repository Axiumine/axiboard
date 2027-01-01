// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What stands over a merge request's page when there is something to say: it has conflicts, other open ones change the
// same files. With what each offers.
import type { MergeRequestHead } from '@axiboard/shared/remote/dto-gitlab';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { Overlaps } from '../../../../src/common/pr-overlap';
import type { KeyBinding } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import { plainText } from '../../ui/kit';
import type { Tone } from '../../ui/tone';
import { startResolving, type Conflicted } from '../forges/conflict-state';
import type { MenuEntry } from '../forges/dialogs';
import { overlapLine, useOverlap } from '../forges/overlap';

export interface MrExtra {
  readonly line: { readonly text: string; readonly tone: Tone };
  readonly key: KeyBinding;
  readonly entries: readonly MenuEntry[];
}

export interface MrExtraPlaces {
  readonly conflicts: (asked: Conflicted) => void;
  readonly overlap: (found: Overlaps) => void;
}

/** `project` is the host and the project's path with a space between them, as GitLab's answer names them. */
export function useMrExtras(ref: RepoRef, head: MergeRequestHead, project: string, places: MrExtraPlaces): readonly MrExtra[] {
  const shell = useShell();
  const found = useOverlap({ ref, forge: 'gitlab', number: head.iid, open: head.state === 'opened' });
  const extras: MrExtra[] = [];
  if (head.state === 'opened' && head.hasConflicts) {
    const asked: Conflicted = { ref, forge: 'gitlab', number: head.iid, base: head.targetBranch, branch: head.sourceBranch, head: head.sha, project };
    const show = (): void => places.conflicts(asked);
    extras.push({
      line: { text: `This branch has conflicts with ${plainText(head.targetBranch)} · x shows them`, tone: 'warning' },
      key: { key: 'x', label: 'conflicts', run: show },
      entries: [
        { title: 'Show conflicts', run: show },
        { title: 'Resolve with an agent', run: () => startResolving(shell, asked) },
      ],
    });
  }
  if (found) {
    const show = (): void => places.overlap(found);
    extras.push({ line: { text: `${overlapLine(found, 'gitlab')} · w shows them`, tone: 'muted' }, key: { key: 'w', label: 'same files', run: show }, entries: [{ title: 'Merge requests changing the same files', run: show }] });
  }
  return extras;
}
