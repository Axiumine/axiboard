// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Stop all" and "Mark as done", which ask first about what runs, what pauses and what can be deleted.
import { projectSessions } from '@axiboard/shared/project-groups';
import { markDoneQuestion, type DoneWorktree, type RunningWork } from '@axiboard/shared/project-questions';
import type { LiveState, Project } from '@axiboard/shared/remote/dto';
import { sessionTitle } from '@axiboard/shared/session-rows';
import { act } from '../../ui/act';
import { attempt } from '../attempt';
import { change, type Deps } from './session-actions';

type Live = Readonly<Record<string, LiveState>>;

/** What is still alive in a project: its running sessions, and the tasks running in any folder it works in. */
export async function runningWork(deps: Deps, project: Project, live: Live): Promise<RunningWork> {
  const running = new Map(
    projectSessions(project)
      .filter((session) => live[session.sessionId] && !live[session.sessionId]?.exited)
      .map((session) => [session.sessionId, session]),
  );
  const paths = [...new Set([project.root, ...project.folders.map((folder) => folder.path)])];
  const tasks = await Promise.all(
    paths.map(async (projectPath) => {
      const listed = await deps.link.request('list-project-tasks', projectPath).catch(() => null);
      return (listed?.tasks ?? []).filter((task) => task.run?.running).map((task) => ({ projectPath, label: task.label }));
    }),
  );
  return { sessions: [...running.values()].map((session) => ({ sessionId: session.sessionId, title: sessionTitle(session), busy: !!live[session.sessionId]?.busy })), tasks: tasks.flat() };
}

async function stopWork(deps: Deps, running: RunningWork): Promise<void> {
  for (const session of running.sessions) await attempt(deps.dialogs, () => act(deps.link, 'stop-session', session.sessionId));
  for (const task of running.tasks) await attempt(deps.dialogs, () => act(deps.link, 'stop-task', task.projectPath, task.label));
}

const counted = (count: number, word: string): string[] => (count ? [`${count} ${word}${count === 1 ? '' : 's'}`] : []);

export async function stopAll(deps: Deps, project: Project, live: Live): Promise<void> {
  const running = await runningWork(deps, project, live);
  const busy = running.sessions.filter((session) => session.busy).length;
  const parts = [...counted(running.sessions.length, 'session'), ...counted(running.tasks.length, 'task'), ...(busy ? [`${busy} working`] : [])];
  if (!parts.length) {
    deps.dialogs.notice(`Nothing is running in ${project.name}.`);
    return;
  }
  if (!(await deps.dialogs.confirm({ title: `Stop all in ${project.name}?`, text: parts.join(', '), yes: 'Stop all', danger: true }))) return;
  await stopWork(deps, running);
  deps.reload();
}

/** The project's worktrees, each marked dirty when git reports uncommitted changes right now. */
async function worktreesOf(deps: Deps, project: Project): Promise<DoneWorktree[]> {
  const worktrees = project.folders.filter((folder) => folder.mode === 'worktree');
  if (!worktrees.length) return [];
  const status = await deps.link.request('get-project-git-status', project.id, { force: true }).catch(() => null);
  return worktrees.map((folder) => {
    const git = status?.byPath?.[folder.path];
    return { path: folder.path, branch: folder.branch ?? '', dirty: !!(git?.git && git.dirty) };
  });
}

/** Deletes the worktrees; one that picked up changes since it was shown clean is kept, and said. */
async function deleteWorktrees(deps: Deps, project: Project, worktrees: readonly DoneWorktree[]): Promise<void> {
  const kept: string[] = [];
  for (const { path, dirty } of worktrees) {
    const result = await deps.link.request('detach-project-folder', project.id, path, { removeWorktree: true, force: dirty }).catch((error: unknown) => ({ error: String(error), dirty: false }));
    if (result.error) kept.push(`${path}: ${result.dirty ? 'It has uncommitted changes.' : result.error}`);
  }
  if (kept.length) deps.dialogs.notice(`${project.name} is done. Not deleted and staying on disk: ${kept.join('; ')}`, 'error');
}

/** Asks what becomes of the worktrees; false when the user leaves it. */
async function askDone(deps: Deps, question: NonNullable<ReturnType<typeof markDoneQuestion>>): Promise<'keep' | 'delete' | null> {
  const choices = [{ id: 'keep', title: 'Mark as done' }, ...(question.deleteLabel ? [{ id: 'delete', title: question.deleteLabel }] : [])];
  if (!(await deps.dialogs.confirm({ title: question.title, text: question.message, yes: 'Mark as done', danger: true }))) return null;
  if (!question.deleteLabel) return 'keep';
  const picked = await deps.dialogs.pick({ title: question.title, choices });
  return picked === 'keep' || picked === 'delete' ? picked : null;
}

/** Reopening is one step. Marking done asks only when there is something to ask about. */
export async function toggleDone(deps: Deps, project: Project, live: Live): Promise<void> {
  if (project.status === 'done') {
    await change(deps, 'update-project', project.id, { status: 'active' });
    return;
  }
  const [running, worktrees] = await Promise.all([runningWork(deps, project, live), worktreesOf(deps, project)]);
  const question = markDoneQuestion(project, { running, schedules: project.schedules.filter((schedule) => schedule.enabled), worktrees });
  const answer = question ? await askDone(deps, question) : 'keep';
  if (!answer) return;
  await stopWork(deps, running);
  if (!(await change(deps, 'update-project', project.id, { status: 'done' }))) return;
  if (answer === 'delete') await deleteWorktrees(deps, project, worktrees);
  deps.reload();
}
