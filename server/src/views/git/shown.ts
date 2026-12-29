// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which repositories the History shows: one, or several merged; the choice is kept for each project while the
// program runs.
import { chooseRepos, historyRepos, repoLabel, selectionPatch, type RepoUi } from '@axiboard/shared/git-repo-choice';
import type { Repository } from '@axiboard/shared/remote/dto-git';
import { toggleRepoInSelection } from '@axiboard/shared/repo-selection';
import { useState } from 'react';
import type { Dialogs } from '../../ui/contract';

const chosen = new Map<string, RepoUi>();

export interface Shown {
  /** The folders shown, in the project's order. */
  readonly folders: readonly string[];
  /** The one the fetch, the push and the settings are of. */
  readonly primary: string | undefined;
  readonly label: (folder: string) => string;
  /** Asks which repository to add or take away. */
  readonly choose: (dialogs: Dialogs) => Promise<void>;
}

/** `only`: the view was opened for one repository, and shows it alone. */
export function useShown(projectId: string, repos: readonly Repository[], only: string | undefined): Shown {
  const [, redraw] = useState(0);
  const offered = historyRepos(repos);
  const saved = chosen.get(projectId) ?? {};
  const all = offered.map((repo) => repo.path);
  const selection = only && all.includes(only) ? { primary: only, paths: [only] } : chooseRepos(offered, saved.gitRepos, saved.gitRepo);
  const label = (folder: string): string => repoLabel(folder, offered);
  const choose = async (dialogs: Dialogs): Promise<void> => {
    const choices = all.map((path) => ({ id: path, title: `${selection.paths.includes(path) ? '✓' : ' '} ${label(path)}`, detail: path }));
    const path = await dialogs.pick({ title: 'Repositories shown', choices });
    if (!path) return;
    chosen.set(projectId, selectionPatch(toggleRepoInSelection(selection, path, all)));
    redraw((n) => n + 1);
  };
  return { folders: selection.paths, primary: selection.primary ?? undefined, label, choose };
}
