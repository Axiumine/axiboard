// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// worktrees.ts — the widgets of the worktrees of the project's repositories: all of them, and those on a branch that is
// merged. The second only says which can go: they are removed in their own list, one by one.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { CATALOG } from '../catalog';
import { itemsOf, partsSummary, partTime, troubleOf } from '../repo-parts';
import type { RepoPart } from '../sources';
import type { MergedItem, MergedSource, WorktreeItem, WorktreesSource } from '../sources-git';
import type { IconName, Row, Tone, WidgetView } from '../types';
import { fromSources } from '../view-state';
import type { WidgetDef } from '../widget';
import { branchText, noneOr, numberText, upstreamText } from './git-words';

/** “Fix the tax”, “2 sessions”. */
function sessionText(sessions: WorktreeItem['sessions']): string {
  if (sessions.length > 1) return `${sessions.length} sessions`;
  return sessions.map(({ title }) => title || 'a session').join('');
}

function signOf({ isMissing, isModified }: WorktreeItem): { state: string; tone: Tone } {
  if (isMissing) return { state: 'folder missing', tone: 'bad' };
  if (isModified === null) return { state: 'not read', tone: 'neutral' };
  return isModified ? { state: 'modified', tone: 'warn' } : { state: 'clean', tone: 'good' };
}

/** What is at work, then what has something not committed; the main one first of all. */
function rankOf({ isMain, sessions, isModified, isMissing }: WorktreeItem): number {
  const signs = [isMain, sessions.length > 0, isModified === true, !isMissing];
  const first = signs.indexOf(true);
  return first < 0 ? signs.length : first;
}

function iconOf({ isMain, sessions }: WorktreeItem): IconName {
  if (sessions.length) return 'session';
  return isMain ? 'folder' : 'branch';
}

/** The session at work in it is beside its branch, and how far it is from its upstream beside its state: a narrow card has room for no more. */
function worktreeRow(item: WorktreeItem, part: RepoPart<WorktreeItem>, { isIndented, now }: { isIndented: boolean; now: number }): Row {
  const { path, name, branch, head, isLocked, upstream, sessions } = item;
  const isAway = !!upstream && (upstream.ahead !== 0 || upstream.behind !== 0);
  const { state, tone } = signOf(item);
  return {
    key: path,
    icon: iconOf(item),
    tone,
    text: [branchText(branch, head), sessionText(sessions)].filter(Boolean).join(' · '),
    detail: [partTime(part, now), sessions.length ? '' : 'no session', isLocked ? 'locked' : '', `in ${name}`].filter(Boolean).join(' · '),
    state: isAway ? `${state} · ${upstreamText(upstream)}` : state,
    ...(isIndented && { indent: 1 }),
    open: { op: 'open-tab', tab: 'git', view: 'worktrees', repoPath: part.repoPath },
  };
}

function worktreesView({ parts }: WorktreesSource, now: number): WidgetView {
  const { trouble, ...summary } = partsSummary(parts, 'worktrees', '');
  const shown = parts.filter(({ items }) => items.length);
  if (!shown.length) return noneOr('No worktrees', trouble);
  const isIndented = shown.length > 1;
  const rows = shown.flatMap((part): Row[] => {
    const own = [...part.items].sort((a, b) => rankOf(a) - rankOf(b)).map((item) => worktreeRow(item, part, { isIndented, now }));
    if (!isIndented) return own;
    const open = { op: 'open-tab', tab: 'git', view: 'worktrees', repoPath: part.repoPath } as const;
    return [{ key: part.key, isHeading: true, icon: 'folder', text: part.name, meta: numberText(part.total), open }, ...own];
  });
  return { state: 'ready', body: { kind: 'rows', rows }, ...summary, count: summary.count.trim(), ...(trouble && { trouble }) };
}

const worktrees: WidgetDef = {
  ...CATALOG.worktrees,
  sources: ['worktrees'],
  shape: 'rows',
  opens: { op: 'open-tab', tab: 'git', view: 'worktrees' },
  view: (input) => fromSources(input, ['worktrees'], ({ worktrees: source }) => worktreesView(source, input.now)),
};

/**
 * Which can go was found some minutes ago, and how each worktree is now is known better: only one that is still there, on
 * the commit that was looked at, with nothing that is not committed and not locked, is said to be merged.
 */
const canGo = ({ head, branch }: MergedItem, now: WorktreeItem | undefined): now is WorktreeItem => !!now && now.head === head && now.branch === branch && now.isModified === false && !now.isLocked && !now.isMissing;

function cleanupRow({ repoPath }: RepoPart<MergedItem>, { path, branch, base, repository }: MergedItem, { name, sessions }: WorktreeItem): Row {
  const inUse = sessionText(sessions);
  const open = { op: 'open-merged', repoPath, mainPath: repository } as const;
  return {
    key: path,
    icon: 'merge',
    text: branch,
    ...(inUse ? { state: 'in use', tone: 'busy' as const, detail: `merged into ${base} · used by ${inUse} · in ${name}` } : { state: 'merged', tone: 'good' as const, detail: `into ${base} · in ${name}` }),
    buttons: [{ label: 'Remove…', action: open }],
    open,
  };
}

function cleanupView({ merged, worktrees: all }: { merged: MergedSource; worktrees: WorktreesSource }): WidgetView {
  const { isLeast, asOf, trouble } = partsSummary(merged.parts, 'merged', '');
  const missing = trouble ?? troubleOf(all.parts, 'worktrees');
  const isCut = !!isLeast || all.parts.some(({ failed }) => failed);
  // How they were before is no ground to say that one can go.
  const byPath = new Map(itemsOf(all.parts.filter(({ failed }) => !failed)).map((item) => [item.path, item]));
  const rows = merged.parts.flatMap((part) =>
    part.items.flatMap((item) => {
      const now = byPath.get(item.path);
      return canGo(item, now) ? [cleanupRow(part, item, now)] : [];
    }),
  );
  if (!rows.length) return noneOr('Nothing to clean up', missing);
  return {
    state: 'ready',
    body: { kind: 'rows', rows },
    count: `${numberText(rows.length)}${isCut ? '+' : ''}`,
    total: rows.length,
    ...(isCut && { isLeast: true }),
    ...(asOf !== undefined && { asOf }),
    ...(missing && { trouble: missing }),
  };
}

const cleanup: WidgetDef = {
  ...CATALOG.cleanup,
  sources: ['merged', 'worktrees'],
  shape: 'rows',
  opens: { op: 'open-tab', tab: 'git', view: 'worktrees' },
  view: (input) => fromSources(input, ['merged', 'worktrees'], cleanupView),
};

export { cleanup, worktrees };
