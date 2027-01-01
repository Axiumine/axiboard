// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// With several repositories shown, each has its Pull and its Push on the desktop: here they ask which one.
import type { Repository } from '@axiboard/shared/remote/dto-git';
import type { Dialogs } from '../../ui/contract';
import { plainText } from '../../ui/plain-text';
import type { Shown } from './shown';

interface PickRepo {
  readonly dialogs: Dialogs;
  readonly shown: Shown;
  readonly repos: readonly Repository[];
  /** The repository of the row under the cursor, which the choice starts on; '' when there is none. */
  readonly under: string;
}

const headOf = ({ branch }: Repository): string => branch || 'detached HEAD';

/** The repository asked of: the one shown, or the one picked of several; none when the choice is left. */
export async function pickRepo({ dialogs, shown, repos, under }: PickRepo, title: string): Promise<{ repo: Repository; where: string } | undefined> {
  const several = shown.folders.length > 1;
  const choices = repos.filter((repo) => shown.folders.includes(repo.path)).map((repo) => ({ id: repo.path, title: plainText(shown.label(repo.path)), detail: plainText(headOf(repo)) }));
  const folder = several ? await dialogs.pick({ title, choices, initial: under }) : shown.primary;
  const repo = repos.find((one) => one.path === folder);
  return repo && { repo, where: several ? ` (${shown.label(repo.path)})` : '' };
}
