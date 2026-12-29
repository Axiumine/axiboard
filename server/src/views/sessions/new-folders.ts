// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The folders of "New project": what Git says of each, how to work in it, the env files a worktree copies, and the
// repositories found inside the first one.
import type { FolderGitAnswer } from '@axiboard/shared/remote/dto-git';
import { pickFolder } from './folder-picker';
import type { Deps } from './session-actions';

export interface FolderSpec {
  readonly path: string;
  readonly mode: 'in-place' | 'worktree';
  readonly copyEnv?: readonly string[];
}

const DONE = 'done';

/** What Git says of the folder; null from an engine that cannot say. */
async function gitOf({ link }: Deps, path: string): Promise<FolderGitAnswer | null> {
  if (!link.has('get-folder-git-status')) return null;
  return link.request('get-folder-git-status', path).catch(() => ({ git: false }));
}

/** The env files a new worktree copies: the default ones, ticked and unticked until "Done". */
async function askEnv({ link, dialogs }: Deps, path: string): Promise<readonly string[] | null> {
  if (!link.has('list-folder-env-files')) return [];
  const { files, defaults } = await link.request('list-folder-env-files', path);
  let chosen = [...defaults];
  let at = DONE;
  while (files.length) {
    const picked = await dialogs.pick({ title: 'Env files to copy to the worktree', choices: [{ id: DONE, title: 'Done' }, ...files.map((file) => ({ id: file, title: `${chosen.includes(file) ? '[x]' : '[ ]'} ${file}` }))], initial: at });
    if (picked === null) return null;
    if (picked === DONE) break;
    at = picked;
    chosen = chosen.includes(picked) ? chosen.filter((file) => file !== picked) : [...chosen, picked];
  }
  return chosen;
}

/** A plain folder is used in place; a repository asks. null when the user leaves. */
async function askFolder(deps: Deps, path: string): Promise<FolderSpec | null> {
  const git = await gitOf(deps, path);
  if (git && !git.git) return { path, mode: 'in-place' };
  const mode = await deps.dialogs.pick({
    title: `How to work in ${path}`,
    choices: [
      { id: 'in-place', title: 'In place', ...(git?.branch ? { detail: `on ${git.branch}` } : {}) },
      { id: 'worktree', title: 'New worktree' },
    ],
  });
  if (mode === null) return null;
  if (mode !== 'worktree') return { path, mode: 'in-place' };
  const copyEnv = await askEnv(deps, path);
  return copyEnv && { path, mode: 'worktree', copyEnv };
}

/** The repositories inside the first folder, when the user wants them too. */
async function insideOf({ link, dialogs }: Deps, path: string): Promise<readonly string[]> {
  if (!link.has('find-folder-repositories')) return [];
  const found = await link.request('find-folder-repositories', path).catch(() => null);
  const paths = (found?.repos ?? []).map((repo) => repo.path).filter((repo) => repo !== path);
  if (!paths.length) return [];
  const some = found?.limited ? ' The search stopped early: some may be missing.' : '';
  return (await dialogs.confirm({ title: 'Add the repositories inside it too?', text: `${paths.join('\n')}${some}`, yes: 'Add them' })) ? paths : [];
}

/** One folder, and after the first one the repositories inside it, added to `folders`. */
async function addFolder(deps: Deps, path: string, folders: FolderSpec[]): Promise<void> {
  const first = !folders.length;
  const spec = await askFolder(deps, path);
  if (spec) folders.push(spec);
  if (!spec || !first) return;
  for (const repo of await insideOf(deps, path)) await addFolder(deps, repo, folders);
}

/** Folders one at a time until "Done"; null when the user leaves. */
export async function askFolders(deps: Deps): Promise<FolderSpec[] | null> {
  const folders: FolderSpec[] = [];
  for (;;) {
    const listed = folders.map(({ path, mode }) => `${path} (${mode})`).join(', ');
    const picked = await deps.dialogs.pick({
      title: 'Folders it works in',
      choices: [
        { id: DONE, title: 'Done', detail: listed || 'None: only the project folder' },
        { id: 'add', title: 'Add a folder…' },
      ],
    });
    if (picked === null) return null;
    if (picked === DONE) return folders;
    const path = await pickFolder(deps.link, deps.dialogs);
    if (path !== null) await addFolder(deps, path, folders);
  }
}
