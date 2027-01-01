// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the changes to a pull request take from the shell, in one value.
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { PullRequestRepo } from '@axiboard/shared/remote/dto-review';
import { useCopy } from '../../ui/clipboard';
import { useShell } from '../../ui/hooks';
import { useChange } from '../forges/hooks';
import { useRepoDialogs } from '../forges/repo-name';
import type { PullContext } from './pull-actions';

export function usePullContext(ref: RepoRef, repo: PullRequestRepo | undefined, after: () => void): PullContext {
  const { link } = useShell();
  const dialogs = useRepoDialogs()(ref.folder);
  const copy = useCopy();
  const change = useChange(after);
  return { link, dialogs, copy, change, ref, repo };
}
