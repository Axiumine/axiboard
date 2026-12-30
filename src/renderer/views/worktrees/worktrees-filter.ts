// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which worktrees the Worktrees tab's filter combo and search keep. worktrees-list.ts gives them out again.
import { textOr } from '../../../common/unknown-values';
import { WT_KIND_LABELS } from './worktrees-data';
import type { LiveByPath, Worktree } from './worktrees-data';

type Keeps = (wt: Worktree, running: LiveByPath | null) => boolean;

const madeBy =
  (kind: string): Keeps =>
  (wt) =>
    wt.kind === kind;

/** The combo's choices that leave some worktrees out, each with what it keeps (the sort orders and labels are in worktrees-data.ts). */
const FILTER_KEEPS: ReadonlyMap<string, Keeps> = new Map<string, Keeps>([
  ['changes', (wt) => !!wt.dirty],
  ['unpushed', (wt) => (wt.ahead || 0) > 0],
  ['running', (wt, running) => (running?.get(wt.path) || []).length > 0],
  ['attached', (wt) => !!wt.attached],
  ['unattached', (wt) => !wt.attached],
  ['locked', (wt) => !!wt.locked],
  ['missing', (wt) => !wt.exists],
  ['claude', madeBy('claude')],
  ['codex', madeBy('codex')],
  ['axiboard', madeBy('axiboard')],
]);

/** Whether the filter combo's choice keeps `wt`. `running` maps a worktree's path to its running sessions. */
export function wtFilterMatches(wt: Worktree, filter: string | undefined, running: LiveByPath | null = null): boolean {
  const keeps = filter === undefined ? undefined : FILTER_KEEPS.get(filter);
  return keeps ? keeps(wt, running) : true;
}

export function wtMatches(wt: Worktree, query: string | null | undefined): boolean {
  if (!query) return true;
  const q = query.toLowerCase();
  return [wt.branch, wt.path, wt.head, WT_KIND_LABELS[String(wt.kind)], wt.lockReason, wt.locked ? 'locked' : '', wt.exists ? '' : 'missing'].some((value) => textOr(value).toLowerCase().includes(q));
}
