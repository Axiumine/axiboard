// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a worktree holds that is nowhere else, as the desktop's panel shows it: its uncommitted files and the commits no
// remote has, read with worktree-changes. Read-only.
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.
import type { Change, Unpushed, UnpushedCommit, Worktree, WorktreeChanges } from './remote/dto-git';
import { plural } from './worktree-list';

/** Whether a row offers the panel: a checkout on disk. */
function canShowChanges(wt: Pick<Worktree, 'exists' | 'bare'>): boolean {
  return wt.exists && !wt.bare;
}

/** Whether the list already knows of work not committed or not pushed (the button is lit). */
function hasPendingWork(wt: Pick<Worktree, 'dirty' | 'ahead'>): boolean {
  return wt.dirty === true || (wt.ahead || 0) > 0;
}

const marked = (letter: string | undefined): boolean => !!letter && letter !== ' ' && letter !== '?';

/** Staged, unstaged, both, untracked or conflicted, in words. */
function changeState(change: Pick<Change, 'status' | 'indexStatus' | 'worktreeStatus'>): string {
  if (change.status === 'untracked') return 'Untracked';
  if (change.status === 'conflicted') return 'Conflicted';
  const staged = marked(change.indexStatus);
  if (staged && marked(change.worktreeStatus)) return 'Staged + unstaged';
  return staged ? 'Staged' : 'Unstaged';
}

function statsText(stats: { insertions?: number; deletions?: number } | null | undefined): string {
  if (!stats || (!stats.insertions && !stats.deletions)) return '';
  return `+${stats.insertions || 0} −${stats.deletions || 0}`;
}

/** Where the commits were compared, in words: "origin/feat", "any remote branch", "main". */
function unpushedBase(unpushed: Pick<Unpushed, 'kind' | 'base'> | null | undefined): string {
  if (!unpushed) return '';
  if (unpushed.kind === 'upstream' || unpushed.kind === 'local') return unpushed.base;
  return unpushed.kind === 'remotes' ? 'any remote branch' : '';
}

/** `unpushed`: a desktop from before sends none. */
type VerdictInput = Pick<WorktreeChanges, 'branch' | 'detached' | 'operation' | 'behind' | 'changesTotal'> & { unpushed?: Unpushed };

const NO_UNPUSHED: Unpushed = { kind: 'none', base: '', total: 0, commits: [], truncated: false };

/** What removing the worktree does to the commits that are nowhere else. */
function commitsLine(info: VerdictInput, unpushed: Unpushed): string {
  const count = unpushed.total;
  const these = count === 1 ? 'it' : 'them';
  if (unpushed.kind === 'local') {
    const after = info.detached ? ` On no branch: removing the worktree leaves ${these} only in git's reflog.` : ` The branch ${info.branch} keeps ${these} unless you delete it.`;
    return `${plural(count, 'commit')} not in ${unpushed.base} (the repository has no remote).${after}`;
  }
  if (info.detached) return `${plural(count, 'commit')} on no branch and no remote: removing the worktree leaves ${these} only in git's reflog.`;
  const where = unpushed.kind === 'upstream' ? `pushed to ${unpushed.base}` : 'on any remote (the branch has no upstream)';
  return `${plural(count, 'commit')} not ${where}. Removing the worktree keeps the branch ${info.branch}; deleting the branch too loses ${these}.`;
}

/** What is said when nothing would be lost. */
function safeLine(unpushed: Unpushed): string {
  if (unpushed.kind === 'none') return 'Nothing uncommitted. There is no remote to check the commits against.';
  if (unpushed.kind === 'local') return `Nothing uncommitted, and every commit is in ${unpushed.base}: removing it loses no work.`;
  return `Nothing uncommitted, and every commit is on ${unpushed.kind === 'upstream' ? unpushed.base : 'a remote branch'}: removing it loses no work.`;
}

/** What is in progress or uncommitted there. */
function workLines(info: VerdictInput, files: number): string[] {
  const lines = info.operation ? [`A ${info.operation} is in progress here.`] : [];
  if (files) lines.push(`${plural(files, 'uncommitted file')}: removing the worktree loses ${files === 1 ? 'it' : 'them'}.`);
  return lines;
}

/**
 * Whether the worktree can go without losing work, as { safe, lines }: what is uncommitted, what is not pushed, and
 * what removing it does to each.
 */
function changesVerdict(info: VerdictInput): { safe: boolean; lines: string[] } {
  const files = info.changesTotal || 0;
  const unpushed = info.unpushed ?? NO_UNPUSHED;
  const lines = workLines(info, files);
  if (unpushed.total) lines.push(commitsLine(info, unpushed));
  const safe = !files && !unpushed.total && !info.operation;
  if (safe) lines.push(safeLine(unpushed));
  if (info.behind) lines.push(`${plural(info.behind, 'commit')} behind ${unpushed.base || 'its upstream'}.`);
  return { safe, lines };
}

/** What the unpushed section says when there is nothing to list. */
function emptyUnpushed(unpushed: Unpushed, base: string): string {
  if (unpushed.kind === 'upstream') return `Everything is pushed to ${base}.`;
  return unpushed.kind === 'remotes' ? 'No upstream branch, but every commit is on a remote branch.' : `No remote. Every commit is in ${base}.`;
}

/** The unpushed section's heading note and what it says when there is nothing to list. */
function unpushedSummary(info: Pick<VerdictInput, 'behind' | 'unpushed'>): { meta: string; empty: string } {
  const unpushed = info.unpushed;
  const base = unpushedBase(unpushed);
  const known = unpushed && unpushed.kind !== 'none' ? unpushed : null;
  const count = known?.total ? `${known.total} not on ${base}` : `all on ${base}`;
  const meta = (known ? count : 'no remote') + (info.behind ? ` · ${info.behind} behind` : '');
  return { meta, empty: known ? emptyUnpushed(known, base) : 'There is no remote to compare with.' };
}

/** "3 files · +12 −4" for the uncommitted section. */
function changesMeta(info: Pick<WorktreeChanges, 'changesTotal' | 'stats'>): string {
  return [info.changesTotal ? plural(info.changesTotal, 'file') : '', statsText(info.stats)].filter(Boolean).join(' · ');
}

/** "2 files +3 −0" for a commit. */
function commitStat(commit: Pick<UnpushedCommit, 'files' | 'insertions' | 'deletions'>): string {
  return [commit.files ? plural(commit.files, 'file') : '', statsText(commit)].filter(Boolean).join(' ');
}

export { canShowChanges, hasPendingWork, changeState, statsText, unpushedBase, changesVerdict, unpushedSummary, changesMeta, commitStat };
