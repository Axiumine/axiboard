// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees tab of the phone: the model is in shared/src/worktree-*.ts. Here is what needs the phone's own session
// titles and file paths.

import { parentOf } from '@/files/computer-path';
import { cliLabel, relativeTime, sessionTitle, type LiveState, type Session } from '@/sessions/model';
import type { Branches, MergedList, PrunePreview, RemoveResult, SortOrder, StartAfter, Worktree, WorktreeKind, WorktreeListing, WorktreeRepository, WorktreeSettings, MergedWorktree } from '@axiboard/shared/remote/dto-git';
import { previewTemplate as sharedPreview } from '@axiboard/shared/worktree-create';
import { visibleRepositories as sharedVisible, type WorktreeFilter } from '@axiboard/shared/worktree-list';
import { mergedChoices as sharedMerged, type MergedChoice } from '@axiboard/shared/worktree-remove';
import { ACTIVITY_ORDER, sessionActivity } from '@axiboard/shared/worktree-sessions';

export { CREATE_MODES, createdText, createSpec, DEFAULT_PATH_TEMPLATE, existingChoices, formRef, refFolderName, remoteLocalName, START_OPTIONS, startPointChoices, type CreateForm, type CreateMode, type CreateResult, type CreateSpec, type RefChoice as Choice } from '@axiboard/shared/worktree-create';
export { groupKey, groupSelected, groupSelection, selectedGroups, toggleGroupSelection } from '@axiboard/shared/worktree-groups';
export {
  basename,
  filterMatches,
  FILTERS,
  findWorktree,
  folderFor,
  isPathInside,
  KIND_HELP,
  KIND_LABELS,
  patternsList,
  patternsText,
  plural,
  rowPath,
  shortPath,
  SORT_ORDERS,
  sortWorktrees,
  summaryText,
  toggleGroup,
  worktreeBadges,
  worktreeLabel,
  worktreeMatches,
  worktreeTime,
  type Badge,
} from '@axiboard/shared/worktree-list';
export { baseChoices, prunedText, removeReady } from '@axiboard/shared/worktree-remove';
export { sessionActivity, sessionsByWorktree } from '@axiboard/shared/worktree-sessions';
export type { MergedChoice, WorktreeFilter };
export type { WorktreeKind, Worktree, WorktreeRepository, SortOrder, StartAfter, WorktreeSettings, WorktreeListing, Branches, RemoveResult, MergedWorktree, MergedList, PrunePreview };

/** The repositories to show, each with its worktrees filtered and sorted. */
export function visibleRepositories(repositories: WorktreeRepository[], query: string, order: SortOrder, filter: WorktreeFilter = 'all', running: Map<string, Session[]> | null = null) {
  return sharedVisible(repositories, { query, order, filter, running });
}

export type RunningChoice = { session: Session; title: string; hint: string };

/**
 * The sessions running in a worktree, as the desktop lists them from the row's
 * "N running": the ones that need you first, then the newest; each with its
 * CLI, what it is doing and when it last spoke.
 */
export function runningSessionChoices(sessions: Session[], live: Record<string, LiveState>, now = Date.now()): RunningChoice[] {
  const rank = (session: Session) => ACTIVITY_ORDER.indexOf(sessionActivity(live[session.sessionId]));
  return [...sessions]
    .sort((a, b) => rank(a) - rank(b) || String(b.modified || '').localeCompare(String(a.modified || '')))
    .map((session) => {
      const when = session.modified || session.created;
      const hint = [cliLabel(session), sessionActivity(live[session.sessionId]), when ? relativeTime(when, now) : ''].filter(Boolean).join(' · ');
      return { session, title: sessionTitle(session), hint };
    });
}

/** The folder template filled in for a preview; the computer adds a number when the folder is taken. */
export function previewTemplate(template: string, repo: Pick<WorktreeRepository, 'mainPath'> | null, ref: string, projectRoot: string): string {
  return sharedPreview(template, { repo, ref, projectRoot });
}

/** The merged worktrees as choices. */
export function mergedChoices(result: Pick<MergedList, 'worktrees'>, repo: Pick<WorktreeRepository, 'mainPath'>, homeDir: string, running: Map<string, Session[]>): MergedChoice[] {
  return sharedMerged(result, { repo, homeDir, running });
}

/** The folder that holds a path: /a/b/c → /a/b. */
export function parentFolder(p: string): string {
  return parentOf(String(p || ''));
}
