// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where a fixer works: in the worktree of the rejected commit while it is there, holds nothing more than that commit and
// nobody is in it, otherwise in a new one that starts from that commit.

import fs from 'fs';
import { isInside } from '../real-path';
import { newWorktree } from '../session-control-worktree';
import type { CreateWorktree, NewWorktree } from '../session-control-worktree';
import { QueueError } from './engine';
import type { QueueEntry } from './engine';
import type { Running } from './orphans';
import type { RunGit } from './worktree-git';

export interface PlaceAsked {
  projectId: string;
  /** The main checkout. */
  repository: string;
  entry: QueueEntry & { commit: string };
  cli: string;
  running: readonly Running[];
}

export interface FixPlaceDeps {
  git: RunGit;
  createWorktree: CreateWorktree;
}

/** The linked worktree that has the branch checked out. */
async function worktreeOf(git: RunGit, repository: string, branch: string): Promise<string | null> {
  const { stdout } = await git(['worktree', 'list', '--porcelain'], repository);
  const found = stdout
    .split('\n\n')
    .map((block) => block.split('\n'))
    .find((lines) => lines.includes(`branch refs/heads/${branch}`));
  const folder = found?.[0]?.slice('worktree '.length);
  return folder && folder !== repository ? folder : null;
}

async function freeWorktree({ git }: FixPlaceDeps, { repository, entry, running }: PlaceAsked): Promise<string | null> {
  const folder = entry.branch ? await worktreeOf(git, repository, entry.branch) : null;
  if (!folder || !fs.existsSync(folder) || running.some((one) => isInside(one.folder, folder))) return null;
  // A later commit or a file that is not committed is somebody's other work: the fixer's land would send it too.
  const head = await git(['rev-parse', 'HEAD'], folder);
  const changed = await git(['status', '--porcelain'], folder);
  return head.stdout.trim() === entry.commit && changed.code === 0 && !changed.stdout.trim() ? folder : null;
}

/** `fix/<name>`, with a number when a branch has it. */
async function freeBranch({ git }: FixPlaceDeps, { repository, entry }: PlaceAsked): Promise<string> {
  const base = `fix/${entry.name.split(/\W+/).filter(Boolean).join('-') || 'commit'}`;
  const taken = async (branch: string): Promise<boolean> => (await git(['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], repository)).code === 0;
  let branch = base;
  let number = 1;
  while (await taken(branch)) {
    number += 1;
    branch = `${base}-${number}`;
  }
  return branch;
}

const refuse = (message: string): never => {
  throw new QueueError('refused', message);
};

export async function fixPlace(deps: FixPlaceDeps, asked: PlaceAsked): Promise<NewWorktree & { made: boolean }> {
  const old = await freeWorktree(deps, asked);
  if (old) return { path: old, made: false };
  const { projectId, repository, entry, cli } = asked;
  const branch = await freeBranch(deps, asked);
  const made = await newWorktree(deps.createWorktree, { id: projectId }, { folder: repository, branch, cli, startPoint: entry.commit }, refuse);
  return { ...made, made: true };
}
