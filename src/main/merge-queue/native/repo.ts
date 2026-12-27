// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The repository a queue works in, as git knows it: where its files are, the commands that have to succeed, the refs
// that keep the queued commits alive, and the target branch on origin.

import path from 'path';
import { QueueError } from '../engine';
import { repositoryOf } from '../repositories';
import type { RunGit } from '../worktree-git';
import { FOLDER } from './store';

export interface Repo {
  git: RunGit;
  /** The main checkout. */
  root: string;
  commonDir: string;
  /** Where the queue keeps its files. */
  dir: string;
}

export async function openRepo(git: RunGit, folder: string): Promise<Repo> {
  const found = await repositoryOf(git, folder);
  if (!found) throw new QueueError('not-a-repo', 'This folder is not in a git repository.');
  return { git, ...found, dir: path.join(found.commonDir, FOLDER) };
}

/** What a command that has to succeed prints. */
export async function say(git: RunGit, folder: string, args: string[]): Promise<string> {
  const { code, stdout, stderr } = await git(args, folder);
  if (code !== 0) throw new QueueError('failed', `git ${args.find((arg) => !arg.startsWith('-') && !arg.includes('='))} failed: ${stderr.trim().slice(0, 500)}`);
  return stdout;
}

export const ok = async (git: RunGit, folder: string, args: string[]): Promise<boolean> => (await git(args, folder)).code === 0;

export const originRef = (branch: string): string => `refs/remotes/origin/${branch}`;

/** A file of a commit or ref, or null when it is not there. */
export async function blob({ git, root }: Repo, ref: string, file: string): Promise<string | null> {
  const { code, stdout } = await git(['cat-file', 'blob', `${ref}:${file}`], root);
  return code === 0 ? stdout : null;
}

/** Brings the target branch of origin here; false when origin cannot be reached. */
export function fetchTarget({ git, root }: Repo, target: string): Promise<boolean> {
  return ok(git, root, ['fetch', '--quiet', 'origin', `+refs/heads/${target}:${originRef(target)}`]);
}

export const entryRef = (id: string): string => `refs/${FOLDER}/entries/${id}`;
export const PUSHING_REF = `refs/${FOLDER}/pushing`;

export async function keep({ git, root }: Repo, ref: string, commit: string): Promise<void> {
  await say(git, root, ['update-ref', ref, commit]);
}

export async function drop({ git, root }: Repo, refs: string[]): Promise<void> {
  for (const ref of refs) await git(['update-ref', '-d', ref], root);
}

/** The files `commit` changes since it left `base`. */
export async function changedFiles({ git, root }: Repo, base: string, commit: string): Promise<string[]> {
  const { stdout } = await git(['diff', '--name-only', '--no-renames', '-z', `${base}...${commit}`], root);
  return stdout.split('\0').filter(Boolean);
}
