// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's tracks and attached folders.
import { cliChoices, detachQuestion, folderDetail, trackCwdChoices, trackDoneQuestion } from '@axiboard/shared/project-questions';
import type { Params } from '@axiboard/shared/remote/contract';
import type { Project, ProjectFolder, Track } from '@axiboard/shared/remote/dto';
import { fieldsOf } from '../../../../src/common/unknown-values';
import { act } from '../../ui/act';
import { plainText } from '../../ui/plain-text';
import { attempt } from '../attempt';
import { change, type Deps } from './session-actions';
import type { MenuItem } from './session-menu';
import { pickFolder } from './folder-picker';
import { askCopyEnv } from '../files/env-copy';
import { chooseDefaultAgent } from '../projects/default-agent';
import { copyRepoPage } from '../projects/repo-page';

export async function newTrack(deps: Deps, project: Project): Promise<void> {
  const name = (await deps.dialogs.prompt({ title: 'New track', label: 'Name, such as Build', verb: 'create' }))?.trim();
  if (name) await change(deps, 'create-track', project.id, { name });
}

async function renameTrack(deps: Deps, track: Track): Promise<void> {
  const name = (await deps.dialogs.prompt({ title: 'Rename track', label: 'Name', verb: 'rename', initial: track.name }))?.trim();
  if (name && name !== track.name) await change(deps, 'update-track', track.id, { name });
}

async function toggleTrack(deps: Deps, project: Project, track: Track): Promise<void> {
  const status = track.status === 'done' ? 'active' : 'done';
  const pausing = status === 'done' ? trackDoneQuestion(track, project.schedules) : null;
  if (pausing && !(await deps.dialogs.confirm({ title: `Mark “${track.name}” as done?`, text: pausing, yes: 'Mark as done' }))) return;
  await change(deps, 'update-track', track.id, { status });
}

async function deleteTrack(deps: Deps, project: Project, track: Track): Promise<void> {
  const picked = await deps.dialogs.pick({
    title: `Delete track ${track.name}?`,
    choices: [
      // First, so that a second Enter deletes nothing.
      { id: 'cancel', title: 'Cancel' },
      { id: 'keep', title: 'Delete track', detail: `Sessions stay in ${project.name} and keep their former track name.` },
      { id: 'archive', title: 'Delete and archive sessions', detail: 'Archiving stops the running ones and closes their terminals.' },
    ],
  });
  if (picked === 'keep' || picked === 'archive') await change(deps, 'delete-track', track.id, { archiveSessions: picked === 'archive' });
}

async function chooseTrackCwd(deps: Deps, project: Project, track: Track): Promise<void> {
  const choices = trackCwdChoices(project, track).map(({ key, label }) => ({ id: key, title: label }));
  const picked = await deps.dialogs.pick({ title: 'Sessions start in', choices, initial: track.cwd ?? '' });
  if (picked !== null) await change(deps, 'update-track', track.id, { cwd: picked || null });
}

async function chooseTrackCli(deps: Deps, track: Track): Promise<void> {
  const harnesses = await deps.link.request('get-harnesses');
  const choices = cliChoices(harnesses, track.cli).map(({ key, label }) => ({ id: key, title: label }));
  const picked = await deps.dialogs.pick({ title: 'CLI', choices, initial: track.cli ?? '' });
  if (picked !== null) await change(deps, 'update-track', track.id, { cli: picked || null });
}

/** What is done with one track. */
export async function trackMenu(deps: Deps, project: Project, track: Track): Promise<void> {
  const agent = { id: 'agent', title: 'Default agent…', run: () => chooseDefaultAgent(deps, { scope: 'track', id: track.id, projectId: project.id }) };
  const actions: readonly { id: string; title: string; run: () => unknown }[] = [
    // As in the desktop's menu of a track: its task starts sessions on it.
    ...(deps.link.has('list-schedules') ? [{ id: 'new-schedule', title: 'New scheduled task…', run: () => deps.navigation.open('schedules.edit-project', { projectId: project.id, focusOn: { track: track.id } }) }] : []),
    { id: 'rename', title: 'Rename…', run: () => renameTrack(deps, track) },
    { id: 'done', title: track.status === 'done' ? 'Reopen' : 'Mark as done', run: () => toggleTrack(deps, project, track) },
    { id: 'cwd', title: 'Sessions start in…', run: () => chooseTrackCwd(deps, project, track) },
    { id: 'cli', title: 'CLI…', run: () => chooseTrackCli(deps, track) },
    ...(deps.link.has('get-agents') ? [agent] : []),
    { id: 'delete', title: 'Delete…', run: () => deleteTrack(deps, project, track) },
  ];
  const what = await deps.dialogs.pick({ title: track.name, choices: actions.map(({ id, title }) => ({ id, title })) });
  await actions.find(({ id }) => id === what)?.run();
}

/** Asks which track, then what to do with it. */
export async function tracksMenu(deps: Deps, project: Project): Promise<void> {
  const picked = await deps.dialogs.pick({ title: 'Tracks', choices: project.tracks.map((track) => ({ id: track.id, title: track.name, ...(track.status === 'done' ? { detail: 'done' } : {}) })) });
  const track = project.tracks.find((one) => one.id === picked);
  if (track) await trackMenu(deps, project, track);
}

/** A new folder for the project, worked in place or on a worktree of its own. */
export async function attachFolder(deps: Deps, project: Project): Promise<void> {
  const path = await pickFolder(deps.link, deps.dialogs);
  if (path === null) return;
  const mode = await deps.dialogs.pick({
    title: 'How to work in it',
    choices: [
      { id: 'in-place', title: 'In place' },
      { id: 'worktree', title: 'New worktree' },
    ],
  });
  if (mode === null) return;
  if (mode === 'in-place') {
    await change(deps, 'attach-project-folder', project.id, { path });
    return;
  }
  // Where every worktree has the project's branch none is asked, as on the desktop: what is typed would not be used.
  const asked = { title: 'Branch (optional)', label: "Name, such as feature/my-change; empty: the project's own", verb: 'attach' as const };
  const branch = project.sharedBranch === false ? await deps.dialogs.prompt(asked) : '';
  if (branch === null) return;
  const env = await askCopyEnv(deps, path);
  if (env) await attachWorktree(deps, project.id, { path, mode: 'worktree', ...(branch.trim() ? { branch: branch.trim() } : {}), ...env });
}

/** As `change`; a worktree that is there although a hook of it failed is said too. */
async function attachWorktree(deps: Deps, projectId: string, spec: Params<'attach-project-folder'>[1]): Promise<void> {
  await attempt(deps.dialogs, async () => {
    const { warning } = fieldsOf(await act(deps.link, 'attach-project-folder', projectId, spec));
    if (typeof warning === 'string') deps.dialogs.notice(plainText(warning), 'error');
  });
  deps.reload();
}

/** Detaches it; a worktree can lose its checkout too, and a dirty one is asked about again. */
async function detach(deps: Deps, project: Project, folder: ProjectFolder, removeWorktree: boolean): Promise<void> {
  await attempt(deps.dialogs, async () => {
    const result = await deps.link.request('detach-project-folder', project.id, folder.path, folder.mode === 'worktree' ? { removeWorktree } : {});
    if (result.dirty && (await deps.dialogs.confirm({ title: 'The worktree has uncommitted changes', text: `${result.error ?? ''}\n\nRemove it anyway and lose those changes?`, yes: 'Remove anyway', danger: true }))) {
      await act(deps.link, 'detach-project-folder', project.id, folder.path, { removeWorktree: true, force: true });
    } else if (result.error && !result.dirty) throw new Error(result.error);
  });
  deps.reload();
}

/** What is done with one attached folder: look in it, its web page, its settings, and taking it off the project. */
export async function folderMenu(deps: Deps, project: Project, folder: ProjectFolder): Promise<void> {
  const at = { projectId: project.id, folder: folder.path };
  const { title, message } = detachQuestion(project, folder);
  const settings = { id: 'settings', title: 'Folder settings…', run: () => deps.navigation.open('settings.folder', at) };
  const remove = { id: 'delete', title: 'Detach and delete the checkout', run: () => detach(deps, project, folder, true) };
  const actions: MenuItem[] = [
    { id: 'detach', title: 'Detach', detail: plainText(message.split('\n\n').slice(0, 1).join('')), run: () => detach(deps, project, folder, false) },
    ...(folder.mode === 'worktree' ? [remove] : []),
    { id: 'files', title: 'Show in Files', run: () => deps.navigation.open('files.tree', at) },
    { id: 'web', title: 'Copy the repository’s web address', run: () => copyRepoPage(deps, folder.path) },
    ...(deps.link.has('set-folder-settings') ? [settings] : []),
  ];
  // The folder's name is others' text.
  const what = await deps.dialogs.pick({ title: plainText(title), choices: actions.map(({ id, title: label, detail }) => ({ id, title: label, ...(detail ? { detail } : {}) })) });
  await actions.find(({ id }) => id === what)?.run();
}

export async function foldersMenu(deps: Deps, project: Project): Promise<void> {
  const status = await deps.link.request('get-project-git-status', project.id, {}).catch(() => null);
  const picked = await deps.dialogs.pick({ title: 'Attached folders', choices: project.folders.map((folder) => ({ id: folder.path, title: folder.path, detail: folderDetail(folder, status?.byPath?.[folder.path]) })) });
  const folder = project.folders.find((one) => one.path === picked);
  if (folder) await folderMenu(deps, project, folder);
}
