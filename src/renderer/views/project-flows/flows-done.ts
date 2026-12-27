// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The flows that finish: a track or a project marked done (or reopened), everything stopped, a project removed (flows.ts).
import { alertOnTarget, confirmOnTarget } from '../../ui/overlay-target';
import { dropEdit } from '../overview/edit/open-edits';
import type { FlowProject, FlowTrack, FlowsEnv, RunningWork } from './flows-env';
import { answer } from './flows-types';
import type { FlowContext, ProjectFlows, WorktreeState } from './flows-types';
import { askRemoveProject, isRemoveProjectWord } from './remove-project';

/** What this window keeps of a project that was deleted: what was composed of its Overview, which has nothing to be saved to, and its place. */
function forgetProject(env: FlowsEnv, projectId: string): void {
  dropEdit(projectId);
  env.projectsUi.navigationByProject.delete(projectId);
  if (env.projectsUi.selectedProjectId !== projectId) return;
  env.projectsUi.selectedProjectId = null;
  env.saveProjectsUi();
  env.leaveProjectViews();
  env.placeholder.style.display = '';
}

/**
 * Marking a track done pauses its scheduled tasks until it is reopened; say
 * so before doing it. `patch` is the caller's updateTrack wrapper.
 */
async function toggleTrackDone(env: FlowsEnv, project: FlowProject, track: FlowTrack, patch: (fields: { status: string }) => unknown): Promise<void> {
  const toDone = track.status !== 'done';
  if (toDone) {
    const paused = env.schedulesForProject(project).filter((s) => s.trackId === track.id && s.enabled);
    const plural = paused.length === 1 ? '' : 's';
    if (paused.length && !confirmOnTarget(`Mark “${track.name}” as done?\n\n${paused.length} scheduled task${plural} in it will pause until the track is reopened.`)) return;
  }
  await patch({ status: toDone ? 'done' : 'active' });
}

async function reopenProject(env: FlowsEnv, project: FlowProject): Promise<void> {
  const result = answer(await window.api.updateProject(project.id, { status: 'active' }));
  if (result?.error) {
    alertOnTarget(result.error);
    return;
  }
  env.loadProjects();
}

/** The alert of a finished project's worktrees that stay on disk. */
function keptNotice(name: string, kept: readonly string[]): string {
  const one = kept.length === 1;
  const were = one ? 'one worktree was' : `${kept.length} worktrees were`;
  return `${name} is done, but ${were} not deleted and ${one ? 'stays' : 'stay'} on disk:\n\n${kept.join('\n\n')}`;
}

/** What a project is finished with: what ran when it was asked, its worktrees, and whether they are deleted. */
interface Finish {
  running: RunningWork;
  worktrees: readonly WorktreeState[];
  deleteWorktrees: boolean;
}

/** Stops what runs, marks the project done, then deletes its worktrees when asked. */
async function markProjectDone({ env, flows }: FlowContext, project: FlowProject, { running, worktrees, deleteWorktrees }: Finish): Promise<void> {
  if (flows().anyRunningWork(running)) await flows().stopRunningWork(running);
  const result = answer(await window.api.updateProject(project.id, { status: 'done' }));
  if (result?.error) {
    alertOnTarget(result.error);
    return;
  }
  if (deleteWorktrees) {
    const kept = await flows().deleteProjectWorktrees(project, worktrees);
    if (kept.length) alertOnTarget(keptNotice(project.name, kept));
  }
  env.loadProjects();
}

/**
 * Reopening is one click. Marking done asks once, and only when there is
 * something to ask about: running work, schedules, or worktrees. Everything
 * is decided in that dialog; nothing happens until the user confirms.
 */
async function toggleProjectDone(context: FlowContext, project: FlowProject): Promise<void> {
  const { env, flows } = context;
  if (project.status === 'done') {
    await reopenProject(env, project);
    return;
  }
  const running = flows().runningWorkInProject(project);
  // Schedules do not need stopping — a done project simply stops firing
  // them — but the user should hear that before it happens.
  const schedules = env.schedulesForProject(project).filter((s) => s.enabled);
  const worktrees = await flows().projectWorktreesWithState(project);
  let choice: { deleteWorktrees: boolean } | null = { deleteWorktrees: false };
  if (flows().anyRunningWork(running) || schedules.length || worktrees.length) {
    choice = await flows().confirmMarkDone(project, { running, schedules, worktrees });
    if (!choice) return;
  }
  await markProjectDone(context, project, { running, worktrees, deleteWorktrees: choice.deleteWorktrees });
}

/** Stop every running session and task in a project, after confirming. */
async function stopAllInProject({ env, flows }: FlowContext, project: FlowProject): Promise<void> {
  const running = flows().runningWorkInProject(project);
  if (!flows().anyRunningWork(running)) return;
  if (!(await flows().confirmStopWork(project, running))) return;
  await flows().stopRunningWork(running);
  env.loadProjects();
}

async function removeProjectFlow({ env, flows }: FlowContext, project: FlowProject): Promise<void> {
  if (!(await flows().confirmRemoveProject(project))) return;
  const result = answer(await window.api.deleteProject(project.id));
  if (result?.error) {
    alertOnTarget(result.error);
    return;
  }
  forgetProject(env, project.id);
  env.loadProjects();
}

type DoneFlows = Pick<ProjectFlows, 'toggleTrackDone' | 'toggleProjectDone' | 'stopAllInProject' | 'isRemoveProjectWord' | 'confirmRemoveProject' | 'removeProjectFlow'>;

export function doneFlows(context: FlowContext): DoneFlows {
  const { env } = context;
  return {
    toggleTrackDone: (project, track, patch) => toggleTrackDone(env, project, track, patch),
    toggleProjectDone: (project) => toggleProjectDone(context, project),
    stopAllInProject: (project) => stopAllInProject(context, project),
    isRemoveProjectWord,
    /** Ask before a project is removed; resolves true once the user typed the word and confirmed. */
    confirmRemoveProject: (project) => askRemoveProject((options) => env.gitGraphOpenDialog(options), project),
    removeProjectFlow: (project) => removeProjectFlow(context, project),
  };
}
