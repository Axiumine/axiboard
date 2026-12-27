// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-actions-shelve.ts — git's stashes, as Mercurial's shelves: a stashRef is the shelve's name.

import fs from 'fs';
import path from 'path';
import { newNameArg, shelveArg, textOf } from './hg-actions-args';
import { branchExists, clearChoice, hg, nodeById, onFiles, statusOf, updateTo } from './hg-actions-repo';
import type { HgAction, HgCtx } from './hg-actions-repo';

const SHELVE = '--config=extensions.shelve=';
const NO_INDEX = 'Mercurial has no index, so a shelve cannot reinstate one: untick Reinstate Index.';

const stashPush: HgAction = async (ctx, params) => {
  // A file deleted by hand is shelved too, as git stashes it.
  await onFiles(
    ctx,
    ['forget'],
    (await statusOf(ctx, ['--deleted'])).map((entry) => entry.path),
  );
  const args = ['shelve', SHELVE];
  if (params.includeUntracked === true) args.push('--unknown');
  const message = textOf(params.message);
  if (message) args.push(`--message=${message}`);
  // Exit 1: nothing changed, so nothing to shelve.
  await hg(ctx, args, { allowExitCodes: [1] });
  clearChoice(ctx);
  return {};
};

async function unshelve(ctx: HgCtx, name: string, keep: boolean): Promise<void> {
  await hg(ctx, ['unshelve', SHELVE, ...(keep ? ['--keep'] : []), `--name=${name}`]);
}

function restore(keep: boolean): HgAction {
  return async (ctx, params) => {
    const name = shelveArg(params.stashRef);
    if (params.reinstateIndex === true) throw new Error(NO_INDEX);
    await unshelve(ctx, name, keep);
    return { stashRef: name };
  };
}

const stashDrop: HgAction = async (ctx, params) => {
  const name = shelveArg(params.stashRef);
  await hg(ctx, ['shelve', SHELVE, '--delete', '--', name]);
  return { stashRef: name };
};

/** The commit a shelve was made on, from the patch Mercurial keeps beside it. */
async function shelveParent(ctx: HgCtx, name: string): Promise<string> {
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- the regexp has no repetition it can backtrack over; the rule fires on any test of a parameter
  const patch = await fs.promises.readFile(path.join(ctx.dir, '.hg', 'shelved', `${name}.patch`), 'utf8').catch(() => '');
  const parent = /^# Parent {2}([0-9a-f]{40})$/m.exec(patch)?.[1];
  if (!parent) throw new Error(`shelved change '${name}' not found`);
  return nodeById(ctx, parent);
}

const stashCreateBranch: HgAction = async (ctx, params) => {
  const name = newNameArg(params.name);
  if (await branchExists(ctx, name)) throw new Error(`Branch '${name}' already exists`);
  const stashRef = shelveArg(params.stashRef);
  await updateTo(ctx, await shelveParent(ctx, stashRef));
  await hg(ctx, ['bookmark', '--', name]);
  await unshelve(ctx, stashRef, false);
  return { name, stashRef };
};

export const SHELVE_ACTIONS: Readonly<Record<string, HgAction>> = {
  stashPush,
  stashApply: restore(true),
  stashPop: restore(false),
  stashDrop,
  stashCreateBranch,
};
