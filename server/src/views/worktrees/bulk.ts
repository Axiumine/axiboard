// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Asking before several worktrees are removed at once: every one by name, and what goes with their folders.
import { plural } from '@axiboard/shared/worktree-list';
import { isHg, vcsWords } from '@axiboard/shared/worktree-vcs';
import type { Ops } from './ops';

export interface Bulk {
  /** How each one reads: its name, and in brackets what removing it loses. */
  readonly names: readonly string[];
  /** What happens to the branches, and whatever else is to be known. */
  readonly notes: readonly string[];
  readonly preRemoveCmd: string;
}

export function bulkText({ names, notes, preRemoveCmd }: Bulk, hg: boolean): string {
  const hook = preRemoveCmd ? [`Runs ${preRemoveCmd} in each first. One where it fails stays.`] : [];
  return [names.join(', '), '', ...notes, `Files ${vcsWords(hg).tool} ignores there, like node_modules or a copied .env, go with the folders.`, ...hook].join('\n');
}

export const confirmBulk = (ops: Ops, what: string, bulk: Bulk): Promise<boolean> => ops.dialogs.confirm({ title: `Remove ${plural(bulk.names.length, what)}?`, text: bulkText(bulk, isHg(ops.id)), yes: 'Remove', danger: true });
