// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees tab for a paired phone: which of its channels a phone may
// call (remote-api.js). worktrees.js checks every path against the project's
// repositories itself (requireProjectRepository, requireProjectWorktree), so
// this file only checks the shape of each parameter. Parameters are
// positional, in the order of the IPC handlers in main.js.
//
// A phone may change the post-create and pre-remove commands in the worktree
// settings. That is deliberate: a paired phone can already start a terminal
// session and run any command, so locking these two fields would protect
// nothing. The same for "Also run it in worktrees that agents create", which
// has a method of its own (set-worktree-agent-hook), so that a phone knows
// whether this computer takes it.
//
// There are no events here: worktree changes reach phones through
// projects-changed.
//
// list-env-files takes only a folder on the desktop and checks nothing. For a
// phone it takes the project too, and the folder must be one of the project's
// repositories.
//
// The phone's Mercurial screen calls all of these with the project id scoped
// to Mercurial ("hg:<id>"): the window's handlers route them.

import './remote-new-project';
import './remote-schedules';
import { allow } from './remote-api';
import { getHandler } from './ipc-registry';
import { splitVcsId } from '../../shared/src/vcs-id';
import { arrayOf, fields, isBool, isPath, isString, isText, oneOf, optional, type Check } from './remote-checks';
import { fieldsIn, isList } from '../common/unknown-values';

// Free text a phone may also clear: a template, a command, a lock reason.
const isId = isString(200);
// The service resolves a relative path or ~ itself (resolveUserPath).
const isFolder: Check = (v) => typeof v === 'string' && isString(4096)(v) && !v.startsWith('-');
// A ref or a hash, never something git could read as an option.
const isRev: Check = (v) => typeof v === 'string' && isString(300)(v) && !v.startsWith('-');

// Same as COMMAND_LENGTH_MAX in worktree-options.js.
const COMMAND_LENGTH_MAX = 2000;

const SETTINGS_PATCH = fields({
  pathTemplate: isText(500),
  copyPatterns: arrayOf(isText(500), 200),
  copyIgnores: arrayOf(isText(500), 200),
  postCreateCmd: isText(COMMAND_LENGTH_MAX),
  preRemoveCmd: isText(COMMAND_LENGTH_MAX),
  startAfterCreate: oneOf('none', 'claude', 'codex', 'opencode', 'terminal'),
  // The same as SORT_ORDERS in worktree-options.js.
  sortOrder: oneOf('default', 'modifiedDesc', 'modifiedAsc', 'createdDesc', 'createdAsc', 'nameAsc', 'nameDesc', 'changesFirst'),
  collapsedGroups: arrayOf(isText(1000), 100),
});

const CREATE_SPEC = fields(
  {
    repoPath: isPath,
    mode: oneOf('new', 'existing', 'remote', 'detached'),
    branch: optional(isString(300)),
    startPoint: optional(isRev),
    remoteBranch: optional(isString(300)),
    path: optional(isFolder),
    attach: optional(isBool),
    copyEnv: optional(arrayOf(isString(200), 50)),
  },
  ['repoPath', 'mode'],
);

interface EnvFilesDeps {
  requireRepository: (projectId: string, repoPath: string) => Promise<{ mainPath: string }>;
  listEnvFiles: (dir: string) => unknown;
  defaultEnvSelection: (dir: string) => unknown;
}

// What this file uses of worktrees.js and projects.js (still JavaScript).
interface WorktreesModule {
  requireProjectRepository: (projectId: string, repoPath: string) => Promise<{ mainPath: string }>;
}
interface ProjectsModule {
  listEnvFiles: (dir: string) => unknown;
  defaultEnvSelection: (dir: string) => unknown;
}

/**
 * (client, projectId, repoPath) → the env files of one of the project's
 * repositories, as the window's list-env-files answers. requireRepository
 * throws for a folder that is not one of them.
 */
export function envFilesForPhone({ requireRepository, listEnvFiles, defaultEnvSelection }: EnvFilesDeps) {
  return async (_client: unknown, projectId: string, repoPath: string) => {
    const { mainPath } = await requireRepository(projectId, repoPath);
    return { ok: true, files: listEnvFiles(mainPath), defaults: defaultEnvSelection(mainPath) };
  };
}

/** Whether a repository of get-project-worktrees' answer is `repoPath`, or has a share there. */
const holds =
  (repoPath: string) =>
  (repo: Record<string, unknown>): boolean => {
    const shares = repo['worktrees'];
    return repo['mainPath'] === repoPath || (isList(shares) && shares.some((share) => fieldsIn(share)['path'] === repoPath));
  };

/**
 * The repository of the Mercurial screen that `repoPath` is, or is a share of, as the window lists them:
 * worktrees.ts knows Git's only, and no project by the scoped id.
 */
export function listedRepository(list: (projectId: string) => unknown) {
  return async (projectId: string, repoPath: string) => {
    const repositories = fieldsIn(await list(projectId))['repositories'];
    const found = isList(repositories) ? repositories.map(fieldsIn).find(holds(repoPath)) : undefined;
    if (!found) throw new Error('Not a repository of this project');
    return { mainPath: String(found['mainPath']) };
  };
}

const mercurialRepository = listedRepository((projectId) => getHandler('get-project-worktrees')?.fn(null, projectId));

// Wired on first use: worktrees.js and projects.js need the app's database.
const realEnvFiles = envFilesForPhone({
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- wired on first use, as said above
  requireRepository: (projectId, repoPath) => (splitVcsId(projectId).vcs === 'hg' ? mercurialRepository(projectId, repoPath) : (require('./worktrees') as WorktreesModule).requireProjectRepository(projectId, repoPath)),
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- wired on first use, as said above
  listEnvFiles: (dir) => (require('./projects') as ProjectsModule).listEnvFiles(dir),
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- wired on first use, as said above
  defaultEnvSelection: (dir) => (require('./projects') as ProjectsModule).defaultEnvSelection(dir),
});

allow('get-project-worktrees', [isId]);
allow('get-worktree-settings', [isId]);
allow('set-worktree-settings', [isId, SETTINGS_PATCH]);
allow('set-worktree-agent-hook', [isId, fields({ postCreateForAgents: isBool })], { channel: 'set-worktree-settings' });
allow('list-worktree-branches', [isId, isPath]);
allow('suggest-worktree-path', [isId, isPath, isString(300)]);
allow('worktree-create', [isId, CREATE_SPEC]);
allow('worktree-run-post-create', [isId, isPath]);
allow('worktree-remove', [
  isId,
  isPath,
  optional(
    fields({
      force: isBool,
      unlock: isBool,
      deleteBranch: isBool,
      forceDeleteBranch: isBool,
      skipPreRemove: isBool,
    }),
  ),
]);
allow('worktree-delete-branch', [isId, isPath, isString(300), optional(fields({ force: isBool }))]);
allow('worktree-merged', [isId, isPath, isRev]);
allow('worktree-lock', [isId, isPath, optional(isText(1000))]);
allow('worktree-unlock', [isId, isPath]);
allow('worktree-move', [isId, isPath, isFolder]);
allow('worktree-repair', [isId, isPath, optional(arrayOf(isPath, 100))]);
allow('worktree-prune-preview', [isId, isPath]);
allow('worktree-prune', [isId, isPath, optional(fields({ detachStale: isBool }))]);
allow('worktree-attach', [isId, isPath]);
allow('worktree-detach', [isId, isPath]);
// Read-only: what a worktree holds that is nowhere else, before removing it.
allow('worktree-changes', [isId, isPath]);
allow('worktree-file-diff', [isId, isPath, isString(4096)]);
allow('list-env-files', [isId, isPath], { run: realEnvFiles });
