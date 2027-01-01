// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// knowledge-view.ts — what the Node Knowledge tab works out itself on the phone and in the terminal: which folder it
// shows, how a folder is named, what Impact asks and the words of a few of its views. The rest of the reading of
// codebase-memory-mcp's answers is knowledge-model.ts.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { baseName } from './computer-path';

type ImpactAgainst = 'uncommitted' | 'branch' | 'since';

type FolderLike = { path: string; mode?: string; sourcePath?: string | null; branch?: string | null };

/** What impactArgs is given: what to compare with, what to show and how far, and the next page of the dependents. */
type ImpactAsked = { against: string; ref?: string; scope?: string; depth?: number; fixpoint?: boolean; cursor?: string | null | undefined };

const IMPACT_AGAINST: readonly { key: ImpactAgainst; label: string }[] = [
  { key: 'uncommitted', label: 'Uncommitted' },
  { key: 'branch', label: 'Branch vs base' },
  { key: 'since', label: 'Since a ref' },
];

const ADR_TEMPLATE = '# Architecture decisions\n\n## Context\n\n## Decision\n\n## Consequences\n\n## Status\nAccepted\n';

/** The most bytes a decision record takes. */
const ADR_MAX_BYTES = 8000;

/** Since what the changes are read: HEAD for the uncommitted work, the ref for the commits since it or the base. */
function sinceArgs(against: string, ref: string): Record<string, unknown> {
  if (against === 'uncommitted') return { since: 'HEAD' };
  if (!ref) return {};
  if (against === 'since') return { since: ref };
  return against === 'branch' ? { base_branch: ref } : {};
}

/**
 * detect_changes' arguments, as the desktop sends them: uncommitted work against HEAD, a branch against its base (CBM
 * picks it when none is given), or the commits since a ref; each changed symbol's callers two steps out.
 */
function impactArgs({ against, ref = '', scope = 'impact', depth = 2, fixpoint, cursor }: ImpactAsked): Record<string, unknown> {
  const steps = Math.max(1, Math.min(8, depth));
  const end = fixpoint ? { fixpoint: true } : {};
  const args: Record<string, unknown> = { scope, direction: 'inbound', depth: steps, via: true, limit: 100, changed_limit: 100, ...end, ...sinceArgs(against, ref.trim()) };
  if (cursor) args.impact_cursor = cursor;
  return args;
}

/**
 * The folder the tab shows: the one picked if still there, else the first attached folder with a graph (the code), else
 * the project folder's graph, else the first attached folder, else the first.
 */
function chooseFolder(folders: readonly { path: string; indexed?: boolean; mode?: string }[], picked: string | undefined): string | null {
  if (picked && folders.some((f) => f.path === picked)) return picked;
  const attached = folders.filter((f) => f.mode !== 'project');
  return (attached.find((f) => f.indexed) ?? folders.find((f) => f.indexed) ?? attached.at(0) ?? folders.at(0))?.path ?? null;
}

/** A folder's name in the tab: "Project folder" for the project's own, else its last part, and "worktree" for a worktree. */
function folderLabel(f: FolderLike): string {
  if (f.mode === 'project') return 'Project folder';
  return `${baseName(f.path)}${f.mode === 'worktree' ? ' · worktree' : ''}`;
}

/** The folders "Link now" links: the attached ones, not the project folder. */
function linkableFolders<T extends FolderLike>(folders: readonly T[]): T[] {
  return folders.filter((f) => f.mode !== 'project');
}

/** What a worktree is a checkout of, and what happens to its graph; null for any other folder. */
function worktreeNote(f: FolderLike): string | null {
  if (f.mode !== 'worktree') return null;
  const of = f.sourcePath ? ` of ${baseName(f.sourcePath)}` : '';
  const branch = f.branch ? `, branch ${f.branch}` : '';
  return `Worktree${of}${branch}. Its code graph is its own, deleted when it leaves the project.`;
}

/**
 * How an agent gets the code graph, for the Agents card: from its own config ('global'), from the computer for each
 * session ('session'), or not at all without codebase-memory-mcp. OpenCode's is added to its service, which needs 2.4.1.
 */
function agentGraphNote(id: 'claude' | 'codex' | 'opencode', how: string | null | undefined): string {
  if (how === 'global') return 'has it in its own config';
  if (how !== 'session') return 'needs codebase-memory-mcp';
  return `gets it per session from the computer${id === 'opencode' ? '. Needs OpenCode 2.4.1 or newer.' : ''}`;
}

/** "410", or "500 of 1,345 listed" when codebase-memory-mcp sent fewer rows than there are. */
function countText(total: number, listed: number): string {
  return listed < total ? `${listed.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} listed` : total.toLocaleString('en-US');
}

export { IMPACT_AGAINST, ADR_TEMPLATE, ADR_MAX_BYTES, impactArgs, chooseFolder, folderLabel, linkableFolders, worktreeNote, agentGraphNote, countText };
export type { ImpactAgainst, ImpactAsked, FolderLike };
