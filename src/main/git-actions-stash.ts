// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph actions on stashes.

import * as git from './git';
import { args, execGit, gitCtx, shown } from './git-actions-run';
import type { ActionContext, ActionDefinition } from './git-actions-run';
import { assertSafePositionalArg, assertValidNewRefName } from './git-actions-refs';

type Params<P> = P | null | undefined;

export const stashActions: Record<string, ActionDefinition> = {
  stashPush: {
    async run(dir: string, params: Params<{ includeUntracked?: boolean; message?: string }>, ctx?: ActionContext | null) {
      const { includeUntracked = false, message } = args(params);
      const argv = ['stash', 'push'];
      if (includeUntracked) argv.push('--include-untracked');
      if (message) argv.push('-m', shown(message));
      await execGit(argv, gitCtx(dir, ctx));
      return {};
    },
  },
  stashApply: {
    async run(dir: string, params: Params<{ stashRef: string; reinstateIndex?: boolean }>, ctx?: ActionContext | null) {
      const { stashRef, reinstateIndex = false } = args(params);
      assertSafePositionalArg(stashRef, 'stash-ref');
      const argv = ['stash', 'apply'];
      if (reinstateIndex) argv.push('--index');
      argv.push(stashRef);
      await execGit(argv, gitCtx(dir, ctx));
      return { stashRef };
    },
  },
  stashPop: {
    async run(dir: string, params: Params<{ stashRef: string; reinstateIndex?: boolean }>, ctx?: ActionContext | null) {
      const { stashRef, reinstateIndex = false } = args(params);
      assertSafePositionalArg(stashRef, 'stash-ref');
      const argv = ['stash', 'pop'];
      if (reinstateIndex) argv.push('--index');
      argv.push(stashRef);
      await execGit(argv, gitCtx(dir, ctx));
      return { stashRef };
    },
  },
  stashDrop: {
    async run(dir: string, params: Params<{ stashRef: string }>, ctx?: ActionContext | null) {
      const { stashRef } = args(params);
      assertSafePositionalArg(stashRef, 'stash-ref');
      await execGit(['stash', 'drop', stashRef], gitCtx(dir, ctx));
      return { stashRef };
    },
  },
  stashCreateBranch: {
    async run(dir: string, params: Params<{ name: string; stashRef: string }>, ctx?: ActionContext | null) {
      const { name, stashRef } = args(params);
      await assertValidNewRefName(name, gitCtx(dir, ctx));
      if (await git.branchExists(dir, name)) throw new Error(`Branch '${name}' already exists`);
      assertSafePositionalArg(stashRef, 'stash-ref');
      await execGit(['stash', 'branch', name, stashRef], gitCtx(dir, ctx));
      return { name, stashRef };
    },
  },
};
