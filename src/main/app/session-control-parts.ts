// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Small parts of app/session-control-wiring.ts: the tasks of a folder, Claude Code's answers carried to a new session's
// folder, and the log of changes as the window shows it.

import { spawn } from 'node:child_process';
import { signalTree } from '../kill-tree';
import type { DbModule } from '../main-types';
import type { UserUndo } from '../manage/change-control';
import type { ChangeLog } from '../manage/change-log';
import { createChangeView } from '../manage/change-view';
import type { ManageSources } from '../manage/manage-types';
import { loadProjectTasks } from '../task-config';
import type { SessionControlWiringDeps } from './session-control-wiring';

/** A folder's tasks as the task manager reads them, and the end of one that does not stop. */
export function taskSources(projects: SessionControlWiringDeps['projects']): Pick<ManageSources, 'tasksIn' | 'killTask'> {
  return {
    tasksIn: (folder) => loadProjectTasks(folder, { parentPath: projects.worktreeParentFor(folder) }),
    killTask: (pid) => {
      signalTree({ pid, kill: () => process.kill(pid, 'SIGKILL') }, 'SIGKILL', { platform: process.platform, spawn });
    },
  };
}

/**
 * Gives the folder a new Claude session starts in the answer Claude Code keeps
 * for its caller's folder about external CLAUDE.md imports (claude-trust.ts),
 * so that it does not ask again there. Never throws.
 */
export async function carryClaudeAnswers({ claudeConfigFiles, copyIncludesDecision, log }: SessionControlWiringDeps, from: string, to: string): Promise<void> {
  for (const file of claudeConfigFiles()) {
    const { error, keys = [] } = await copyIncludesDecision(from, to, { file });
    if (error) log.warn(`[trust] could not carry Claude Code's answer about CLAUDE.md imports: ${error}`);
    else if (keys.length) log.info(`[trust] Claude Code's answer about CLAUDE.md imports now also applies to ${keys.join(', ')}`);
  }
}

/** What the window shows of the log of changes, with the user's undo. */
export function changeViewOf(db: DbModule, log: () => ChangeLog, undo: UserUndo): ReturnType<typeof createChangeView> {
  return createChangeView({
    log,
    names: {
      session: (id) => {
        const cached = db.getCachedSessionInfo(id);
        return db.getMeta(id)?.name || cached?.aiTitle || cached?.summary || id;
      },
      project: (id) => db.listProjects().find((project) => project.id === id)?.name,
      track: (projectId, id) => db.listTracks(projectId).find((track) => track.id === id)?.name,
    },
    undo,
  });
}
