// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The New project dialog's demo data (new-project.fixtures.ts): the folders and what the main process answers.

export const deferred = <T = unknown>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const HOME = '/work/demo';

const ROOT = `${HOME}/Axiboard`;

export const NOTES = `${HOME}/notes`;

export const SHOP = `${HOME}/shop`;

export const API = `${HOME}/api`;

export const MONO = `${HOME}/mono`;

export const DOCS = `${HOME}/docs`;

export const GIT: Record<string, unknown> = {
  [NOTES]: { git: false },
  [DOCS]: { git: false },
  [SHOP]: { git: true, branch: 'main' },
  [API]: { git: true, branch: 'develop' },
  [MONO]: { git: true, branch: 'main' },
};

const ENV: Record<string, unknown> = {
  [API]: { files: ['.env', '.env.local', 'packages/web/.env'], defaults: ['.env'] },
  [MONO]: { files: ['.env', 'libs/core/.env'], defaults: ['.env', 'libs/core/.env'] },
};

const FOUND_MONO = {
  repos: [
    { path: `${MONO}/libs/core`, rel: 'libs/core', kind: 'submodule' },
    { path: `${MONO}/tools/lint`, rel: 'tools/lint', kind: 'checkout' },
    { path: `${MONO}/vendor/<x>`, rel: 'vendor/<x>', kind: 'clone' },
  ],
};

/** The answers a dialog gets when nothing is held back. */
export function base(): Record<string, unknown> {
  return {
    getProjectsRoot: ROOT,
    getFolderGitStatus: (p: string) => Promise.resolve(GIT[p] ?? { git: false }),
    listEnvFiles: (p: string) => Promise.resolve(ENV[p] ?? { files: [], defaults: [] }),
    findFolderRepositories: (p: string) => Promise.resolve(p === MONO ? FOUND_MONO : { repos: [] }),
    createProject: () => Promise.resolve({ project: { id: 'p-new' } }),
  };
}
