// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// With several repositories in a project two requests, or two issues, can have the same number: each page and each
// question about one names its repository.
import { createContext, useContext } from 'react';
import type { Dialogs } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { folderName } from './text';

/** Whether the project has several repositories on the service of the view (repo.tsx says). */
export const SeveralRepos = createContext(false);

/** The repository's name where there are several, else ''. */
export function useRepoName(): (folder: string) => string {
  const several = useContext(SeveralRepos);
  return (folder) => (several ? plainText(folderName(folder)) : '');
}

/** A title or a heading of something of the repository: its name first, where there is one to say. */
export const ofRepo = (name: string, title: string): string => (name ? `${name} · ${title}` : title);

/** The shell's dialogs for what is of one repository: every question names it, where there are several. */
export function useRepoDialogs(): (folder: string) => Dialogs {
  const { dialogs } = useShell();
  const nameOf = useRepoName();
  return (folder) => {
    const name = nameOf(folder);
    if (!name) return dialogs;
    const named = <T extends { title: string }>(asked: T): T => ({ ...asked, title: ofRepo(name, asked.title) });
    return { ...dialogs, confirm: (asked) => dialogs.confirm(named(asked)), prompt: (asked) => dialogs.prompt(named(asked)), pick: (asked) => dialogs.pick(named(asked)) };
  };
}
