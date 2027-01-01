// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The repositories of a project: their branch, changes and latest commits, read again when one changes on disk (the
// views on screen look by themselves too: slow-look.ts).
import type { GitInfo, Repository } from '@axiboard/shared/remote/dto-git';
import { useEffect, useMemo, useRef } from 'react';
import type { Link } from '../../link/link';
import { useEngineEvent, useLoaded, type Loaded } from '../../ui/hooks';
import type { Versions } from './vcs';

/** A burst of changes (an agent writing many files) is read once. */
export const COALESCE_MS = 150;

/** Runs `run` once, a moment after the last of the events that name one of the folders. */
export function useFolderChanges(folders: readonly string[], run: () => void): void {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(run);
  latest.current = run;
  useEngineEvent(({ event, args }) => {
    if (event !== 'git-graph-repo-changed' || !folders.some((folder) => folder === args[0]) || timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      latest.current();
    }, COALESCE_MS);
  });
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
}

export interface Repositories {
  readonly info: Loaded<GitInfo>;
  /** What `info` was read with, for a view that looks again by itself. */
  readonly read: (link: Link) => Promise<GitInfo>;
  /** Those of `only` alone when it is one of them, else every one. */
  readonly repos: readonly Repository[];
}

export function useRepositories(versions: Versions, only?: string): Repositories {
  const { id, ready } = versions;
  const read = async (link: Link): Promise<GitInfo> => {
    if (!ready) return { repositories: [] };
    const answer = await link.request('get-project-git-info', id);
    if (answer.error) throw new Error(answer.error);
    return answer;
  };
  const info = useLoaded(`git-info:${id}:${ready}`, read, ['projects-changed']);
  const all = info.data?.repositories;
  const repos = useMemo(() => {
    const list = all ?? [];
    const one = list.filter((repo) => repo.path === only);
    return one.length ? one : list;
  }, [all, only]);
  useFolderChanges(
    repos.map((repo) => repo.path),
    info.reload,
  );
  return { info, repos, read };
}
