// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which sessions run in which worktree, and what each is doing.
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.
import type { LiveState, Session } from './remote/dto';
import type { WorktreeRepository } from './remote/dto-git';
import { isPathInside, worktreesOf } from './worktree-list';

/**
 * Each worktree under git's path and, when the project stored it another way (a symlink), under that path too, the
 * deepest first; the second of a pair is git's path, which the sessions are counted under.
 */
function worktreePaths(repositories: readonly WorktreeRepository[]): [string, string][] {
  const paths: [string, string][] = [];
  for (const repo of repositories) {
    for (const wt of worktreesOf(repo)) {
      paths.push([wt.path, wt.path]);
      if (wt.attachedPath) paths.push([wt.attachedPath, wt.path]);
    }
  }
  return paths.sort((a, b) => b[0].length - a[0].length);
}

/**
 * Running sessions by worktree path. A session counts for the deepest worktree it runs in, so one in
 * .claude/worktrees/x is not also counted for the main checkout around it.
 */
function sessionsByWorktree<S extends Pick<Session, 'sessionId' | 'projectPath'>>(repositories: readonly WorktreeRepository[], sessions: readonly S[], live: Readonly<Record<string, LiveState | undefined>>): Map<string, S[]> {
  const byPath = new Map<string, S[]>();
  const paths = worktreePaths(repositories);
  const seen = new Set<string>();
  for (const session of sessions) {
    const state = live[session.sessionId];
    if (!state || state.exited || seen.has(session.sessionId) || !session.projectPath) continue;
    seen.add(session.sessionId);
    const home = paths.find(([p]) => isPathInside(session.projectPath, p));
    if (!home) continue;
    byPath.set(home[1], [...(byPath.get(home[1]) ?? []), session]);
  }
  return byPath;
}

/** What a running session is doing, in the words of the desktop's list. */
function sessionActivity(state: Partial<LiveState> | undefined): string {
  if (state?.attention) return 'Needs you';
  if (state?.starting) return 'Starting';
  if (state?.busy) return 'Working';
  return 'Open';
}

/** The order the running sessions of a worktree are listed in. */
const ACTIVITY_ORDER: readonly string[] = ['Needs you', 'Working', 'Starting', 'Open'];

export { sessionsByWorktree, sessionActivity, ACTIVITY_ORDER };
