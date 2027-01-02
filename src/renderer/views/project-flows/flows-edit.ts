// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The flows that add, rename and take away: tracks, a project's and a session's name, attached folders (flows.ts).
import { alertOnTarget, confirmOnTarget } from '../../ui/overlay-target';
import type { FlowFolder, FlowProject, FlowSession, FlowTrack, FlowsEnv } from './flows-env';
import { answer } from './flows-types';
import type { ApiResult, FlowContext, ProjectFlows } from './flows-types';

async function promptNewTrack(env: FlowsEnv, project: FlowProject): Promise<void> {
  const name = await env.showPromptDialog({ title: 'New track', label: 'Name', placeholder: 'Build', confirm: 'Create', help: 'A track is one line of work inside the project, with its own sessions. It starts in the project folder unless you change it.' });
  if (!name) return;
  const result = answer(await window.api.createTrack(project.id, { name, cwd: null }));
  if (result?.error) {
    alertOnTarget(result.error);
    return;
  }
  env.loadProjects();
}

async function renameProjectFlow(env: FlowsEnv, project: FlowProject): Promise<void> {
  const name = await env.showPromptDialog({ title: 'Rename project', label: 'Name', value: project.name, confirm: 'Rename', help: 'The folder on disk keeps its name.' });
  if (!name || name === project.name) return;
  const result = answer(await window.api.updateProject(project.id, { name }));
  if (result?.error) {
    alertOnTarget(result.error);
    return;
  }
  env.loadProjects();
}

async function renameTrackFlow(env: FlowsEnv, track: FlowTrack): Promise<void> {
  const name = await env.showPromptDialog({ title: 'Rename track', label: 'Name', value: track.name, confirm: 'Rename' });
  if (!name || name === track.name) return;
  const result = answer(await window.api.updateTrack(track.id, { name }));
  if (result?.error) {
    alertOnTarget(result.error);
    return;
  }
  env.loadProjects();
}

/**
 * Rename a session, the same as the Sessions tab does inline: the name is
 * stored beside the transcript, and typing the session's own title back
 * clears it, so the title follows the CLI's again.
 */
async function renameSessionFlow(env: FlowsEnv, session: FlowSession): Promise<void> {
  const fallback = session.aiTitle || session.summary || '';
  const current = session.name || fallback;
  const name = await env.showPromptDialog({ title: 'Rename session', label: 'Name', value: current, confirm: 'Rename' });
  if (!name || name === current) return;
  const nameToSave = name === fallback ? null : name;
  await window.api.renameSession(session.sessionId, nameToSave);
  session.name = nameToSave;
  env.loadProjects();
}

async function askBranch(env: FlowsEnv, project: FlowProject, folder: string): Promise<string | null> {
  const placeholder = project.slug === undefined ? {} : { placeholder: project.slug };
  return (await env.showPromptDialog({ title: `Branch for ${env.pathBasename(folder)}`, label: 'Branch name', ...placeholder, confirm: 'Attach' })) ?? null;
}

async function attachFolderFlow(env: FlowsEnv, project: FlowProject, mode: string, folderPath: string | null): Promise<void> {
  const folder = folderPath || (await window.api.browseFolder(env.lastAttachedFolder(project)));
  if (!folder) return;
  let branch: string | null = null;
  if (mode === 'worktree' && !env.projectBranchName(project)) {
    branch = await askBranch(env, project, folder);
    if (!branch) return;
  }
  const result = answer(await window.api.attachProjectFolder(project.id, { path: folder, mode, branch }));
  if (result?.error) {
    alertOnTarget(result.error);
    return;
  }
  if (result?.warning) alertOnTarget(result.warning);
  env.loadProjects();
}

/**
 * The one question before a folder leaves a project. A worktree also offers
 * to delete its checkout; keeping it is the default. Cancel changes nothing.
 * Resolves { removeWorktree } to go ahead, or null.
 */
function confirmDetachFolder({ env, dialogs }: FlowContext, project: FlowProject, folder: FlowFolder): Promise<{ removeWorktree: boolean } | null> {
  return dialogs.detachFolder({
    title: `Detach ${env.pathBasename(folder.path)} from ${project.name}?`,
    isWorktree: folder.mode === 'worktree',
    path: folder.path,
    branch: folder.branch,
  });
}

async function detachFolderFlow({ env, flows }: FlowContext, project: FlowProject, folder: FlowFolder): Promise<void> {
  const choice = await flows().confirmDetachFolder(project, folder);
  if (!choice) return;
  const opts = folder.mode === 'worktree' ? { removeWorktree: choice.removeWorktree } : {};
  let result = answer(await window.api.detachProjectFolder(project.id, folder.path, opts));
  if (result?.dirty && confirmOnTarget(`The worktree has uncommitted changes.\n\n${result.error}\n\nRemove it anyway and lose those changes?`)) {
    result = answer(await window.api.detachProjectFolder(project.id, folder.path, { removeWorktree: true, force: true }));
  }
  if (result?.error) {
    alertOnTarget(result.error);
    return;
  }
  env.loadProjects();
}

const wasInTrack = (session: FlowSession, track: FlowTrack, result: ApiResult | null | undefined): boolean => session.trackId === track.id || !!result?.sessionIds?.includes(session.sessionId);

/** A deleted track's session: without it, archived when asked, its terminal kept or forgotten to match. */
function leaveTrack(env: FlowsEnv, session: FlowSession, result: ApiResult | null | undefined, archive: boolean): void {
  Object.assign(session, { trackId: null, formerTrackName: result?.formerTrackName });
  const terminal = session.type === 'terminal';
  if (archive) {
    session.archived = 1;
    env.forgetTerminalHistory(session.sessionId);
    if (terminal) env.forgetPersistedTerminalSession(session.sessionId);
  } else if (terminal) env.persistTerminalSession(session);
}

async function deleteTrackFlow({ env, dialogs }: FlowContext, project: FlowProject, track: FlowTrack): Promise<void> {
  const choice = await dialogs.deleteTrack({ trackName: track.name, projectName: project.name });
  if (!choice) return;
  const result = answer(await window.api.deleteTrack(track.id, choice));
  if (result?.error) {
    alertOnTarget(result.error);
    return;
  }
  for (const session of env.sessionMap.values()) {
    if (wasInTrack(session, track, result)) leaveTrack(env, session, result, choice.archiveSessions);
  }
  if (env.projectsUi.trackByProject[project.id] === track.id) Reflect.deleteProperty(env.projectsUi.trackByProject, project.id);
  await env.loadProjects();
}

type EditFlows = Pick<ProjectFlows, 'promptNewTrack' | 'renameProjectFlow' | 'renameTrackFlow' | 'renameSessionFlow' | 'attachFolderFlow' | 'confirmDetachFolder' | 'detachFolderFlow' | 'deleteTrackFlow'>;

export function editFlows(context: FlowContext): EditFlows {
  const { env } = context;
  return {
    promptNewTrack: (project) => promptNewTrack(env, project),
    renameProjectFlow: (project) => renameProjectFlow(env, project),
    renameTrackFlow: (_project, track) => renameTrackFlow(env, track),
    renameSessionFlow: (session) => renameSessionFlow(env, session),
    attachFolderFlow: (project, mode, folderPath = null) => attachFolderFlow(env, project, mode, folderPath),
    confirmDetachFolder: (project, folder) => confirmDetachFolder(context, project, folder),
    detachFolderFlow: (project, folder) => detachFolderFlow(context, project, folder),
    deleteTrackFlow: (project, track) => deleteTrackFlow(context, project, track),
  };
}
