// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Creating a worktree: what it checks out, where it goes, and what is brought across.

import fs from 'fs';
import path from 'path';
import { hookWarning } from './git-common';
import { postCreateOf } from './worktree-options';
import { copyMatchingFiles } from './worktree-copy';
import { mainOf, requireProjectRepository } from './worktree-repos';
import { git, given, isDirectory, messageOf, resolveUserPath, settingsFor } from './worktree-state';
import { byText, withoutTrailing } from './worktree-text';
import type { CreateWorktreeSpec, RepositoryContext, WorktreeAddOptions } from './worktree-types';

const CREATE_MODES = new Set(['new', 'existing', 'remote', 'detached']);

/** `name` without the dashes and dots it opens with, and the dashes it closes with. */
function trimmedName(name: string): string {
  let start = 0;
  while (start < name.length && '-.'.includes(name.charAt(start))) start += 1;
  return withoutTrailing(name.slice(start), '-');
}

/** A branch name as a folder name: slashes and odd characters become "-". */
export function refFolderName(ref: unknown): string {
  const named: unknown = ref || '';
  return trimmedName(
    String(named)
      .replace(/[\\/]+/g, '-')
      .replace(/[^A-Za-z0-9._-]+/g, '-'),
  ).slice(0, 80);
}

export function renderPathTemplate(template: string, vars: Record<string, string | undefined>): string {
  return template.replace(/\$(BASE_PATH|BASE_ROOT|BASE_NAME|REF_NAME|INDEX|PROJECT_ROOT)/g, (_m: string, name: string) => vars[name] ?? '');
}

/**
 * Where a new worktree goes by default: the template filled in, with a
 * number added (or $INDEX counted up) until the folder is free.
 */
export function suggestPathFor(template: string, { mainPath, ref, projectRoot }: { mainPath: string; ref: unknown; projectRoot: string }): string {
  const base = mainPath.replace(/\.git$/i, '') || mainPath;
  const vars = {
    BASE_PATH: base,
    BASE_ROOT: path.dirname(base),
    BASE_NAME: path.basename(base),
    REF_NAME: refFolderName(ref) || 'worktree',
    PROJECT_ROOT: projectRoot,
  };
  const counted = template.includes('$INDEX');
  for (let index = 1; index < 1000; index += 1) {
    let candidate = renderPathTemplate(template, { ...vars, INDEX: String(index) });
    if (!counted && index > 1) candidate = `${withoutTrailing(candidate, '\\/')}-${index}`;
    candidate = resolveUserPath(candidate, vars.BASE_ROOT);
    if (!fs.existsSync(candidate)) return candidate;
  }
  throw new Error('Could not find a free folder for the worktree');
}

export async function suggestWorktreePath(projectId: string, repoPath: unknown, ref: unknown) {
  const context = await requireProjectRepository(projectId, repoPath);
  const settings = settingsFor(projectId);
  return { ok: true, path: suggestPathFor(settings.pathTemplate, { mainPath: context.mainPath, ref, projectRoot: context.project.root }) };
}

/** Branches to pick from in the create dialog, and which worktree holds each. */
export async function listRepoBranches(projectId: string, repoPath: unknown) {
  const context = await requireProjectRepository(projectId, repoPath);
  const branches = await git.listBranches(context.mainPath);
  const checkedOut: Record<string, string> = {};
  for (const item of context.list) if (item.branch) checkedOut[item.branch] = item.path;
  return {
    ok: true,
    local: branches.local,
    remote: branches.remote,
    checkedOut,
    defaultBranch: await git.defaultBranch(context.mainPath),
    mainBranch: mainOf(context.list).branch || '',
  };
}

/** What the new worktree checks out, or why it cannot. */
type Checkout = { error: string; branch?: undefined; options?: undefined } | { error?: undefined; branch: string; options: WorktreeAddOptions };

const trimmed = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const badName = (branch: string): Checkout => ({ error: `Not a valid branch name: ${branch || '(empty)'}` });

async function newCheckout(context: RepositoryContext, spec: CreateWorktreeSpec): Promise<Checkout> {
  const branch = trimmed(spec.branch);
  if (!(await git.isValidBranchName(context.mainPath, branch))) return badName(branch);
  if (await git.branchExists(context.mainPath, branch)) return { error: `A branch named ${branch} already exists: pick it under Existing branch` };
  return { branch, options: { createBranch: true, startPoint: trimmed(spec.startPoint) } };
}

async function existingCheckout(context: RepositoryContext, spec: CreateWorktreeSpec): Promise<Checkout> {
  const branch = trimmed(spec.branch);
  if (!branch || !(await git.branchExists(context.mainPath, branch))) return { error: `No local branch named ${branch || '(empty)'}` };
  const holder = context.list.find((item) => item.branch === branch);
  if (holder) return { error: `${branch} is already checked out in ${holder.path}` };
  return { branch, options: { createBranch: false } };
}

async function remoteCheckout(context: RepositoryContext, spec: CreateWorktreeSpec): Promise<Checkout> {
  const remoteBranch = trimmed(spec.remoteBranch);
  const remote = (await git.listBranches(context.mainPath)).remote.find((item) => item.name === remoteBranch);
  if (!remote) return { error: `No remote branch named ${remoteBranch || '(empty)'}` };
  const branch = trimmed(spec.branch) || remoteBranch.slice(remote.remote.length + 1);
  if (!(await git.isValidBranchName(context.mainPath, branch))) return badName(branch);
  if (await git.branchExists(context.mainPath, branch)) return { error: `A local branch named ${branch} already exists: pick it under Existing branch` };
  return { branch, options: { createBranch: true, startPoint: remoteBranch, track: true } };
}

function detachedCheckout(_context: RepositoryContext, spec: CreateWorktreeSpec): Promise<Checkout> {
  return Promise.resolve({ branch: '', options: { detach: true, startPoint: trimmed(spec.startPoint) || 'HEAD' } });
}

const CHECKOUTS: Partial<Record<string, (context: RepositoryContext, spec: CreateWorktreeSpec) => Promise<Checkout>>> = {
  new: newCheckout,
  existing: existingCheckout,
  remote: remoteCheckout,
  detached: detachedCheckout,
};

/** How `spec.mode` checks out, or null when it is no way to. */
function checkoutOf(mode: unknown) {
  return typeof mode === 'string' && CREATE_MODES.has(mode) ? CHECKOUTS[mode] : null;
}

function targetOf(context: RepositoryContext, spec: CreateWorktreeSpec, template: string, ref: string): string {
  const { mainPath, project } = context;
  if (spec.path) return resolveUserPath(spec.path, path.dirname(mainPath));
  return suggestPathFor(template, { mainPath, ref, projectRoot: project.root });
}

const isTaken = (target: string): boolean => fs.existsSync(target) && !(isDirectory(target) && fs.readdirSync(target).length === 0);

/** A checkout has tracked files only: bring across what the settings name and the .env files the user ticked. */
function bringAcross(context: RepositoryContext, target: string, spec: CreateWorktreeSpec, settings: ReturnType<typeof settingsFor>): string[] {
  const fromPatterns = copyMatchingFiles(context.mainPath, target, settings.copyPatterns, settings.copyIgnores);
  const env = given.projects.copyEnvFiles(context.mainPath, target, Array.isArray(spec.copyEnv) ? spec.copyEnv : []);
  return [...new Set([...fromPatterns.copied, ...env.copied.map((name) => name.split(path.sep).join('/'))])].sort(byText);
}

/** Attach the new worktree to the project when asked to; what went wrong is a warning. */
async function attach(projectId: string, wanted: boolean | undefined, folder: { path: string; sourcePath: string; branch: string }) {
  const warnings: string[] = [];
  if (!wanted) return { attached: false, warnings };
  const result = await given.projects.registerWorktreeFolder(projectId, folder);
  if (result.error) warnings.push(`Not attached to the project: ${result.error}`);
  return { attached: !result.error, warnings };
}

/** A `post-checkout` hook that failed is told first. */
const withHook = (hook: string, warnings: string[]): string[] => (hook ? [hookWarning(hook), ...warnings] : warnings);

/**
 * Create a worktree. spec: { repoPath, mode: new|existing|remote|detached,
 * branch, startPoint, remoteBranch, path, attach, copyEnv: [names] }.
 * The post-create command is not run here: the renderer runs it next with
 * runPostCreate, so it can show that step on its own.
 */
export async function createWorktree(projectId: string, spec: CreateWorktreeSpec = {}) {
  const context = await requireProjectRepository(projectId, spec.repoPath);
  const { mainPath } = context;
  const prepare = checkoutOf(spec.mode);
  if (!prepare) return { error: 'Pick what the worktree checks out' };
  const checkout = await prepare(context, spec);
  if (checkout.error !== undefined) return { error: checkout.error };
  const { branch, options } = checkout;

  const settings = settingsFor(projectId);
  const target = targetOf(context, spec, settings.pathTemplate, branch || trimmed(spec.startPoint) || 'detached');
  if (isTaken(target)) return { error: `${target} already exists` };
  let hook: string;
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    hook = await git.worktreeAdd(mainPath, target, branch, options);
  } catch (err) {
    return { error: messageOf(err) };
  }
  given.log.info?.(`[worktrees] created ${target} (${branch || 'detached'}) from ${mainPath}`);

  const copied = bringAcross(context, target, spec, settings);
  const { attached, warnings } = await attach(projectId, spec.attach, { path: target, sourcePath: mainPath, branch });
  return {
    ok: true,
    worktree: { path: target, branch, mainPath },
    attached,
    copied,
    warnings: withHook(hook, warnings),
    ...postCreateOf(settings),
  };
}
