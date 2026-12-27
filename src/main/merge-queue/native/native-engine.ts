// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge queue done by the app itself, with git and nothing else: the engine of Windows, where git-mq is not tried.
// It keeps its state in the repository's git folder (store.ts), so it survives the app, and two programs can ask it.

import type { QueueEngine } from '../engine';
import { mergeTarget } from '../worktree-git';
import type { RunGit } from '../worktree-git';
import { runGit } from '../../factory/git-run';
import { cancel, claim, failures, retry, setPaused, status } from './actions';
import { defaultPrograms } from './check-run';
import type { CheckPrograms } from './check-run';
import { findConfig } from './config';
import { drain } from './drain';
import { openRepo } from './repo';
import type { Repo } from './repo';
import { readEvents, setAsideCut, WATCHED } from './store';
import { submit } from './submit';

export interface NativeEngineOptions {
  git?: RunGit;
  programs?: CheckPrograms;
}

export function createNativeEngine({ git = runGit, programs = defaultPrograms() }: NativeEngineOptions = {}): QueueEngine {
  const on = async <T>(folder: string, operation: (repo: Repo) => T | Promise<T>): Promise<T> => {
    const repo = await openRepo(git, folder);
    await setAsideCut(repo.dir);
    return operation(repo);
  };
  return {
    watched: WATCHED,
    status: (folder) => on(folder, (repo) => status(repo, folder)),
    submit: (folder, request) => on(folder, (repo) => submit(repo, folder, request)),
    claim: (folder, request) => on(folder, (repo) => claim(repo, request)),
    cancel: (folder, id) => on(folder, (repo) => cancel(repo, id)),
    retry: (folder, id) => on(folder, (repo) => retry(repo, id)),
    sync: (folder) => on(folder, async (repo) => mergeTarget(git, folder, 'origin', (await findConfig(repo)).target)),
    pause: (folder) => on(folder, (repo) => setPaused(repo, true)),
    resume: (folder) => on(folder, (repo) => setPaused(repo, false)),
    drain: (folder, request) => on(folder, (repo) => drain(repo, programs, request)),
    failures: (folder, query) => on(folder, (repo) => failures(repo, query)),
    events: (folder) => on(folder, (repo) => readEvents(repo.dir)),
  };
}
