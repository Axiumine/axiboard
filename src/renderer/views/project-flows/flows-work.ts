// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is alive in a project (running sessions and tasks, worktrees), how it is stopped or deleted, and the
// confirmations that say so (flows.ts).
import { fieldsIn } from '../../../common/unknown-values';
import type { FlowProject, FlowSchedule, FlowsEnv, RunningWork } from './flows-env';
import { answer } from './flows-types';
import type { FlowContext, ProjectFlows, WorktreeState } from './flows-types';

/** Whether git reports uncommitted changes in a folder's state, as getProjectGitStatus gives it (unread until here). */
const isDirty = (state: unknown): boolean => {
  const { git, dirty } = fieldsIn(state);
  return !!(git && dirty);
};

/** A project's worktrees, each marked dirty when git reports uncommitted changes right now. */
async function projectWorktreesWithState(project: FlowProject): Promise<WorktreeState[]> {
  const worktrees = (project.folders || []).filter((folder) => folder.mode === 'worktree');
  if (!worktrees.length) return [];
  let byPath: Record<string, unknown> = {};
  try {
    byPath = fieldsIn(fieldsIn(await window.api.getProjectGitStatus(project.id, { force: true })).byPath);
  } catch {
    /* the git state is a hint */
  }
  return worktrees.map((folder) => ({ path: folder.path, branch: folder.branch || '', dirty: isDirty(byPath[folder.path]) }));
}

/**
 * Delete the checkouts of a finished project's worktrees. Only the ones the
 * dialog showed as having uncommitted changes are forced, so a checkout that
 * picked up changes after the user looked is kept rather than wiped.
 * Resolves the ones that stay, with why.
 */
async function deleteProjectWorktrees(project: FlowProject, worktrees: readonly WorktreeState[]): Promise<string[]> {
  const kept: string[] = [];
  for (const wt of worktrees) {
    const result = answer(await window.api.detachProjectFolder(project.id, wt.path, { removeWorktree: true, force: wt.dirty }));
    if (!result?.error) continue;
    const why = result.dirty ? 'It has uncommitted changes.' : result.error;
    kept.push(`${wt.path}\n  ${why}`);
  }
  return kept;
}

/**
 * What is still alive in a project: its running sessions, and the tasks
 * running in any folder it works in. Marking a project done stops both, so
 * the user is asked first.
 */
function runningWorkInProject(env: FlowsEnv, project: FlowProject): Required<RunningWork> {
  const sessions = env.projectSessionsAll(project).filter((s) => env.isSessionRunning(s.sessionId));
  const pseudo = typeof env.taskPseudoProject === 'function' ? env.taskPseudoProject(project) : null;
  const tasks = (pseudo?.tasks || []).filter((t) => t.run?.running);
  // Mid-turn sessions are the ones where stopping interrupts real work, so
  // they are called out separately from ones merely sitting at a prompt.
  const busy = sessions.filter((s) => typeof env.sessionBusyState !== 'undefined' && env.sessionBusyState.get(s.sessionId) === true);
  return { sessions, tasks, busy };
}

const anyRunningWork = (running: RunningWork): boolean => running.sessions.length > 0 || running.tasks.length > 0;

/** Stop every running session and task in one project. */
async function stopRunningWork(env: FlowsEnv, running: RunningWork): Promise<void> {
  for (const session of running.sessions) {
    try {
      await window.api.stopSession(session.sessionId);
    } catch {
      /* already gone */
    }
    env.activePtyIds.delete(session.sessionId);
  }
  for (const task of running.tasks) {
    try {
      await window.api.stopTask(task.projectPath, task.label);
    } catch {
      /* already gone */
    }
  }
  env.pollActiveSessions();
}

/** Running sessions (mid-turn ones marked) and tasks, one line each. */
function runningWorkLines(env: FlowsEnv, running: RunningWork): string[] {
  const busyIds = new Set((running.busy || []).map((s) => s.sessionId));
  return [...running.sessions.map((s) => (busyIds.has(s.sessionId) ? `${env.sessionTitle(s)}  · working` : env.sessionTitle(s))), ...running.tasks.map((t) => t.label)];
}

/** Mid-turn sessions are called out, since stopping those interrupts work in progress. */
function busyNote(running: RunningWork): string {
  const n = (running.busy || []).length;
  if (!n) return '';
  const are = n === 1 ? ' is' : 's are';
  return `${n} session${are} mid-turn; stopping interrupts work in progress.`;
}

/** "2 running sessions", or nothing. */
function runningCount(count: number, what: string): string[] {
  if (!count) return [];
  const plural = count === 1 ? '' : 's';
  return [`${count} running ${what}${plural}`];
}

/**
 * Warn before "Stop all" stops a project's running work, or the search bar's
 * Stop the running sessions it shows (`where` says which, e.g. 'matching "api"').
 * Resolves true to go ahead.
 */
function confirmStopWork({ dialogs, flows }: FlowContext, running: RunningWork, where: string): Promise<boolean> {
  const parts = [...runningCount(running.sessions.length, 'session'), ...runningCount(running.tasks.length, 'task')];
  return dialogs.stopWork({ title: `Stop ${parts.join(' and ')} ${where}?`, busyNote: flows().busyNote(running), lines: flows().runningWorkLines(running) });
}

/**
 * The one question before a project is marked done: what stops, what pauses,
 * and whether to keep or delete its worktrees. Keep is the default, so a
 * project can be reopened later exactly as it was. Cancel changes nothing.
 * Resolves { deleteWorktrees } to go ahead, or null.
 */
function confirmMarkDone({ env, dialogs, flows }: FlowContext, project: FlowProject, { running, schedules, worktrees }: { running: RunningWork; schedules: readonly FlowSchedule[]; worktrees: readonly WorktreeState[] }): Promise<{ deleteWorktrees: boolean } | null> {
  const line = (w: WorktreeState): string => {
    const branch = w.branch ? ` · ${w.branch}` : '';
    return `${env.pathBasename(w.path)}${branch}${w.dirty ? '  · uncommitted changes' : ''}`;
  };
  return dialogs.markDone({
    title: `Mark ${project.name} as done?`,
    stopLines: flows().runningWorkLines(running),
    busyNote: flows().busyNote(running),
    scheduleNames: schedules.map((s) => s.name),
    worktrees,
    worktreeLines: worktrees.map(line),
    shortPath: (path) => env.shortPathLabel(path),
  });
}

type WorkFlows = Pick<ProjectFlows, 'projectWorktreesWithState' | 'deleteProjectWorktrees' | 'runningWorkInProject' | 'anyRunningWork' | 'stopRunningWork' | 'runningWorkLines' | 'busyNote' | 'confirmStopWork' | 'confirmMarkDone'>;

export function workFlows(context: FlowContext): WorkFlows {
  const { env } = context;
  return {
    projectWorktreesWithState,
    deleteProjectWorktrees,
    runningWorkInProject: (project) => runningWorkInProject(env, project),
    anyRunningWork,
    stopRunningWork: (running) => stopRunningWork(env, running),
    runningWorkLines: (running) => runningWorkLines(env, running),
    busyNote,
    confirmStopWork: (project, running, { where = `in ${project?.name}` } = {}) => confirmStopWork(context, running, where),
    confirmMarkDone: (project, info) => confirmMarkDone(context, project, info),
  };
}
