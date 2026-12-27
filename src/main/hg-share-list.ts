// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-share-list.ts — the Mercurial twin of what worktrees.ts finds and lists: a project's repositories, the shares
// of each, and the boundary every action goes through, so the page can never point hg at a folder of its own
// choosing. A share is what a worktree is to Git, and the repository it was made from is the main worktree.

import os from 'os';
import path from 'path';
import { findShares, isDirectory, readRecords, realOf, samePath, sharedSource } from './hg-share-repo';
import { headOf, lastCommitOf } from './hg-share-state';
import type { Head } from './hg-share-state';
import { hgRootOf, hgStatus } from './hg-status';
import { findNestedRepos } from './repo-nested';
import { isHgRoot } from './vcs-detect';
import { createdAt, lastModifiedAt, mapLimit, normalizeSettings, suggestPathFor, worktreeKind } from './worktrees';
import type { WorktreeInitContext } from './worktrees';
import type { WorktreeSettings } from './worktree-options';
import { messageOf } from '../common/unknown-values';

const PROJECT_REPO_NAME = 'project';
const CONCURRENCY = 6;

type Project = NonNullable<ReturnType<WorktreeInitContext['db']['getProject']>>;
export type Folder = ReturnType<WorktreeInitContext['db']['listProjectFolders']>[number];

/** A repository of the project: the one shares are made from, and where the project reaches it. */
export interface HgRepository {
  source: string;
  attachedFolders: string[];
  /** The checkouts of it found in the project's folders. */
  dirs: string[];
  nested: boolean;
}

export interface Scope {
  project: Project;
  folders: Folder[];
}

export interface CheckoutContext extends Scope {
  source: string;
  /** The source first, then its shares, the missing ones too. */
  checkouts: string[];
  path: string;
  isMain: boolean;
}

let context: WorktreeInitContext;

function init(ctx: WorktreeInitContext): void {
  context = ctx;
}

const ctx = (): WorktreeInitContext => context;

function settingsFor(projectId: string): WorktreeSettings {
  return normalizeSettings(ctx().db.getSetting(`worktrees:${projectId}`));
}

function scopeOf(projectId: string): Scope {
  const project = ctx().db.getProject(projectId);
  if (!project) throw new Error('Project not found');
  return { project, folders: ctx().db.listProjectFolders(projectId) };
}

const isOwnRoot = (project: Project): boolean => path.isAbsolute(project.root) && isHgRoot(project.root);
const isProjectFolder = (project: Project, folder: string): boolean => isOwnRoot(project) && samePath(folder, project.root);

/** The repositories a folder is in, or holds. */
function repositoriesIn(folder: string): { dir: string; nested: boolean }[] {
  if (!isDirectory(folder)) return [];
  const root = hgRootOf(folder);
  const dirs = root ? [root] : findNestedRepos(folder, isHgRoot);
  return dirs.map((dir) => ({ dir, nested: !root }));
}

/** The project's repositories, one per source: a share that is attached and the repository it came from are one. */
function discoverRepos({ project, folders }: Scope): HgRepository[] {
  const paths = folders.map((folder) => folder.path);
  if (isOwnRoot(project) && !paths.some((folder) => samePath(folder, project.root))) paths.unshift(project.root);
  const repos = new Map<string, HgRepository>();
  for (const folder of paths) {
    for (const { dir, nested } of repositoriesIn(folder)) {
      const source = sharedSource(dir) ?? realOf(dir);
      const repo = repos.get(source) ?? { source, attachedFolders: [], dirs: [], nested: true };
      repos.set(source, repo);
      repo.dirs.push(dir);
      if (!repo.attachedFolders.includes(folder)) repo.attachedFolders.push(folder);
      repo.nested &&= nested;
    }
  }
  return [...repos.values()];
}

/** Shares Axiboard made, or the project attached, whose folder is gone. */
function missingShares(source: string, folders: Folder[]): string[] {
  const attached = folders.filter((folder) => folder.mode === 'worktree' && samePath(folder.sourcePath ?? '', source)).map((folder) => folder.path);
  const known = [...readRecords(source).map((record) => record.path), ...attached].map(realOf);
  return [...new Set(known)].filter((folder) => !isDirectory(folder));
}

/** The source and its shares. */
function checkoutsOf(repo: HgRepository, { project, folders }: Scope, template: string): string[] {
  const suggested = suggestPathFor(template, { mainPath: repo.source, ref: 'share', projectRoot: project.root });
  const shares = [...findShares(repo.source, repo.dirs, [path.dirname(suggested)]), ...missingShares(repo.source, folders)];
  // By path after the main one, as `git worktree list` orders them.
  return [repo.source, ...shares.sort((a, b) => a.localeCompare(b))];
}

const NO_STATE = { dirty: null, lastCommit: null, created: null, modified: null };

async function stateOf(folder: string, head: Head) {
  const [changes, lastCommit] = await Promise.all([hgStatus(folder), lastCommitOf(folder)]);
  const created = createdAt(folder, '.hg');
  const modified = lastModifiedAt(
    folder,
    changes.map((change) => change.path),
    lastCommit,
    created,
  );
  return { dirty: changes.length > 0 || head.merging, lastCommit, created, modified };
}

const NO_HEAD: Head = { node: '', bookmark: '', branch: '', merging: false };

/** What Git's list says of a worktree: the main one is on its bookmark, else its branch; a share without a bookmark is detached. */
function entryOf(folder: string, isMain: boolean, head: Head | null) {
  const { node, bookmark, branch } = head ?? NO_HEAD;
  const on = isMain ? bookmark || branch : bookmark;
  const gone = head ? '' : 'The folder is gone';
  return {
    path: folder,
    head: node,
    branch: on,
    detached: !!head && !on,
    bare: false,
    locked: false,
    lockReason: '',
    prunable: !head,
    prunableReason: gone,
    isMain,
  };
}

async function describeCheckout({ project, folders }: Scope, source: string, checkout: string) {
  const exists = isDirectory(checkout);
  const head = exists ? await headOf(checkout) : null;
  const entry = entryOf(checkout, checkout === source, head);
  const folder = folders.find((item) => samePath(item.path, checkout)) ?? null;
  return {
    ...entry,
    hg: true,
    exists,
    kind: worktreeKind(entry, source, project, folder),
    attached: !!folder,
    projectFolder: isProjectFolder(project, checkout),
    attachedMode: folder?.mode ?? null,
    attachedPath: folder && folder.path !== checkout ? folder.path : null,
    ahead: null,
    behind: null,
    ...(head ? await stateOf(checkout, head) : NO_STATE),
  };
}

async function describeRepository(scope: Scope, repo: HgRepository, template: string) {
  const isProject = isProjectFolder(scope.project, repo.source);
  const meta = path.join(repo.source, '.hg');
  const base = {
    id: meta,
    commonDir: meta,
    name: isProject ? PROJECT_REPO_NAME : path.basename(repo.source),
    ...(isProject && { project: true }),
    mainPath: repo.source,
    bare: false,
    nested: repo.nested,
    attachedFolders: repo.attachedFolders,
  };
  try {
    const checkouts = checkoutsOf(repo, scope, template);
    return { ...base, worktrees: await mapLimit(checkouts, CONCURRENCY, (item) => describeCheckout(scope, repo.source, item)) };
  } catch (err) {
    return { ...base, error: messageOf(err), worktrees: [] };
  }
}

/** Every repository of the project with its shares and their state. */
async function listProjectWorktrees(projectId: string) {
  const scope = scopeOf(projectId);
  const settings = settingsFor(projectId);
  const repositories = await Promise.all(discoverRepos(scope).map((repo) => describeRepository(scope, repo, settings.pathTemplate)));
  const rank = (repo: object) => ('project' in repo ? 0 : 1);
  repositories.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name) || a.mainPath.localeCompare(b.mainPath));
  return { ok: true, repositories, settings, homeDir: os.homedir() };
}

/** The project's repository that `somePath` is a checkout of; throws when it is none of them. */
function findCheckout(projectId: string, somePath: unknown): CheckoutContext {
  const scope = scopeOf(projectId);
  if (typeof somePath !== 'string' || !somePath) throw new Error('A worktree path is required');
  const target = path.resolve(somePath);
  const template = settingsFor(projectId).pathTemplate;
  for (const repo of discoverRepos(scope)) {
    const checkouts = checkoutsOf(repo, scope, template);
    const found = checkouts.find((checkout) => samePath(checkout, target));
    if (found) return { ...scope, source: repo.source, checkouts, path: found, isMain: found === repo.source };
  }
  throw new Error("That folder is not a worktree of this project's repositories");
}

/** findCheckout as the twins are called: what it throws is a rejection. */
const requireProjectRepository = (projectId: string, somePath: unknown): Promise<CheckoutContext> => Promise.resolve().then(() => findCheckout(projectId, somePath));

const folderOf = ({ folders, path: checkout }: CheckoutContext): Folder | null => folders.find((folder) => samePath(folder.path, checkout)) ?? null;

/** Like requireProjectRepository, for what changes a share: never the main working copy or the project folder. */
async function requireProjectShare(projectId: string, sharePath: unknown): Promise<CheckoutContext & { folder: Folder | null }> {
  const found = await requireProjectRepository(projectId, sharePath);
  if (found.isMain) throw new Error('The main worktree cannot be changed here');
  if (isProjectFolder(found.project, found.path)) throw new Error('The project folder cannot be changed here');
  return { ...found, folder: folderOf(found) };
}

/** Which checkout has each bookmark active. */
async function holdersOf(checkouts: readonly string[]): Promise<Map<string, string>> {
  const heads = await mapLimit(checkouts.filter(isDirectory), CONCURRENCY, async (item) => [(await headOf(item)).bookmark, item] as const);
  return new Map(heads.filter(([name]) => name !== ''));
}

export { init, ctx, settingsFor, isProjectFolder, listProjectWorktrees, requireProjectRepository, requireProjectShare, folderOf, holdersOf };
