// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-share-create.ts — a new share: what it checks out, `hg share`, what the project's Worktrees settings bring
// into it and run there. A share gets a bookmark of its own, as a Git worktree gets a branch.

import fs from 'fs';
import path from 'path';
import { readHg, runHg } from './hg-exec';
import { addRecord, enableShare, isDirectory, removeShareFolder } from './hg-share-repo';
import { SHARE_EXTENSION, bookmark, bookmarksOf, headOf } from './hg-share-state';
import type { Bookmark } from './hg-share-state';
import { ctx, holdersOf, requireProjectRepository, requireProjectShare, settingsFor } from './hg-share-list';
import type { CheckoutContext } from './hg-share-list';
import { copyMatchingFiles, hookFailure, resolveUserPath, runUserCommand, suggestPathFor } from './worktrees';
import type { CreateWorktreeSpec } from './worktrees';
import { postCreateOf } from './worktree-options';
import type { WorktreeSettings } from './worktree-options';
import { messageOf } from '../common/unknown-values';

interface Plan {
  /** What the new share updates to: a bookmark name makes that bookmark active. */
  rev: string;
  /** The bookmark to make there, or ''. */
  create: string;
  /** The bookmark the share is on, or ''. */
  branch: string;
}
type Planned = Plan | { error: string };

const NULL_NODE = '0'.repeat(40);
const RESERVED = new Set(['', '.', 'tip', 'null']);

/** Whether Mercurial takes the name for a bookmark, and it cannot be read as an option. */
const isBookmarkName = (name: string): boolean => !RESERVED.has(name) && !name.startsWith('-') && !/[\0\n\r:]/.test(name) && !/^\d+$/.test(name);

/** The changeset to start from: a bookmark's, any revision's, or the main working copy's parent. */
async function startNode(source: string, bookmarks: readonly Bookmark[], startPoint: string): Promise<{ node: string } | { error: string }> {
  const known = bookmarks.find((item) => item.name === startPoint);
  if (known) return { node: known.node };
  const rev = startPoint && startPoint !== 'HEAD' ? startPoint : '.';
  const node = await readHg(['log', `--rev=${rev}`, '--limit=1', '--template={node}'], source).catch(() => '');
  if (node === NULL_NODE) return { error: 'This repository has no commit yet' };
  return node ? { node } : { error: `No revision named ${rev}` };
}

async function planNew(source: string, name: string, startPoint: string): Promise<Planned> {
  if (!isBookmarkName(name)) return { error: `Not a valid bookmark name: ${name || '(empty)'}` };
  const bookmarks = await bookmarksOf(source);
  if (bookmarks.some((item) => item.name === name)) return { error: `A bookmark named ${name} already exists: pick it under Existing bookmark` };
  const start = await startNode(source, bookmarks, startPoint);
  return 'error' in start ? start : { rev: start.node, create: name, branch: name };
}

async function planExisting({ source, checkouts }: CheckoutContext, name: string): Promise<Planned> {
  const bookmarks = await bookmarksOf(source);
  if (!bookmarks.some((item) => item.name === name)) return { error: `No bookmark named ${name || '(empty)'}` };
  const holder = (await holdersOf(checkouts)).get(name);
  return holder ? { error: `${name} is already checked out in ${holder}` } : { rev: name, create: '', branch: name };
}

async function planDetached(source: string, startPoint: string): Promise<Planned> {
  const start = await startNode(source, await bookmarksOf(source), startPoint);
  return 'error' in start ? start : { rev: start.node, create: '', branch: '' };
}

const trimmed = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

function planFor(found: CheckoutContext, spec: CreateWorktreeSpec): Promise<Planned> {
  const branch = trimmed(spec.branch);
  if (spec.mode === 'new') return planNew(found.source, branch, trimmed(spec.startPoint));
  if (spec.mode === 'existing') return planExisting(found, branch);
  if (spec.mode === 'detached') return planDetached(found.source, trimmed(spec.startPoint));
  const why = spec.mode === 'remote' ? 'Mercurial has no remote branches: pull, then start from a bookmark' : 'Pick what the worktree checks out';
  return Promise.resolve({ error: why });
}

/** Share, then update; a share that could not be finished is taken away again. */
async function makeShare(source: string, target: string, plan: Plan): Promise<void> {
  await runHg([SHARE_EXTENSION, 'share', '--noupdate', '--bookmarks', '--', source, target], source);
  try {
    enableShare(target);
    await runHg([SHARE_EXTENSION, 'update', `--rev=${plan.rev}`], target);
    if (plan.create) await bookmark(target, ['--', plan.create]);
  } catch (err) {
    removeShareFolder(target, source);
    throw err;
  }
}

function targetFor(found: CheckoutContext, settings: WorktreeSettings, spec: CreateWorktreeSpec, plan: Plan): string {
  if (spec.path) return resolveUserPath(spec.path, path.dirname(found.source));
  const ref = plan.branch || trimmed(spec.startPoint) || 'detached';
  return suggestPathFor(settings.pathTemplate, { mainPath: found.source, ref, projectRoot: found.project.root });
}

/** A share has tracked files only: bring across what the settings name and the .env files the user ticked. */
function bringAlong(source: string, target: string, settings: WorktreeSettings, names: string[]): string[] {
  const fromPatterns = copyMatchingFiles(source, target, settings.copyPatterns, [...settings.copyIgnores, '.hg', '**/.hg']);
  const env = ctx().projects.copyEnvFiles(source, target, names);
  const copied = [...fromPatterns.copied, ...env.copied.map((name) => name.split(path.sep).join('/'))];
  return [...new Set(copied)].sort((a, b) => a.localeCompare(b));
}

async function attach(projectId: string, share: { path: string; sourcePath: string; branch: string }, wanted: boolean) {
  if (!wanted) return { attached: false, warnings: [] as string[] };
  const { error } = await ctx().projects.registerWorktreeFolder(projectId, share);
  return { attached: !error, warnings: error ? [`Not attached to the project: ${error}`] : [] };
}

/** Whether a share can be made there: nothing yet, or an empty folder. */
const isFree = (target: string): boolean => !fs.existsSync(target) || (isDirectory(target) && fs.readdirSync(target).length === 0);

/** The twin of worktrees.ts createWorktree; a remote branch is the one thing a share cannot check out. */
async function createWorktree(projectId: string, spec: CreateWorktreeSpec = {}) {
  const found = await requireProjectRepository(projectId, spec.repoPath);
  const { source } = found;
  const plan = await planFor(found, spec);
  if ('error' in plan) return plan;
  const settings = settingsFor(projectId);
  const target = targetFor(found, settings, spec, plan);
  if (!isFree(target)) return { error: `${target} already exists` };
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    await makeShare(source, target, plan);
  } catch (err) {
    return { error: messageOf(err) };
  }
  addRecord(source, { path: target, start: (await headOf(target)).node });
  ctx().log?.info?.(`[hg-shares] created ${target} (${plan.branch || 'no bookmark'}) from ${source}`);
  const copied = bringAlong(source, target, settings, Array.isArray(spec.copyEnv) ? spec.copyEnv : []);
  const joined = await attach(projectId, { path: target, sourcePath: source, branch: plan.branch }, !!spec.attach);
  return { ok: true, worktree: { path: target, branch: plan.branch, mainPath: source }, copied, ...joined, ...postCreateOf(settings) };
}

async function suggestWorktreePath(projectId: string, repoPath: unknown, ref: unknown) {
  const { source, project } = await requireProjectRepository(projectId, repoPath);
  return { ok: true, path: suggestPathFor(settingsFor(projectId).pathTemplate, { mainPath: source, ref, projectRoot: project.root }) };
}

/** Bookmarks stand for branches; Mercurial has no remote ones to list. */
async function listRepoBranches(projectId: string, repoPath: unknown) {
  const { source, checkouts } = await requireProjectRepository(projectId, repoPath);
  const bookmarks = await bookmarksOf(source);
  const main = await headOf(source);
  return {
    ok: true,
    hg: true,
    local: bookmarks.map(({ name, node }) => ({ name, head: node, upstream: '' })),
    remote: [] as { name: string; remote: string; head: string }[],
    checkedOut: Object.fromEntries(await holdersOf(checkouts)),
    defaultBranch: bookmarks.some((item) => item.name === '@') ? '@' : '',
    mainBranch: main.bookmark || main.branch,
  };
}

/** The environment of the user's commands, as worktrees.ts gives it. */
const hookEnv = (share: string, source: string, branch: string): Record<string, string> => ({
  AXIBOARD_WORKTREE: share,
  AXIBOARD_MAIN_WORKTREE: source,
  AXIBOARD_BRANCH: branch,
});

/** Run a command of the settings in a share; the answer of one that failed says which and why. */
async function runHook(label: string, command: string, share: string, env: Record<string, string>) {
  const result = await runUserCommand(command, share, env);
  if (result.ok) return { ok: true as const, output: result.output };
  return { ok: false as const, error: hookFailure(label, result), output: result.output };
}

async function runPostCreate(projectId: string, sharePath: unknown) {
  const found = await requireProjectShare(projectId, sharePath);
  const command = settingsFor(projectId).postCreateCmd;
  if (!command) return { ok: true, skipped: true };
  const { bookmark: branch } = await headOf(found.path);
  const ran = await runHook('post-create', command, found.path, hookEnv(found.path, found.source, branch));
  return ran.ok ? ran : { error: ran.error, output: ran.output };
}

export { createWorktree, suggestWorktreePath, listRepoBranches, runPostCreate, hookEnv, runHook };
