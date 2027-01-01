// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions of a folder, or of a project, where sessions are listed: the desktop's folder header and group menus
// (new session, tasks, schedules, folder settings, archive all, add a folder, hide), and "Archive all older".
import type { LiveState, Project, Session } from '@axiboard/shared/remote/dto';
import { folderOf, projectOf } from '@axiboard/shared/session-places';
import { shortProjectPath } from '@axiboard/shared/session-rows';
import { copyRepoPage } from '../projects/repo-page';
import { attempt } from '../attempt';
import { pickFolder } from './folder-picker';
import { openProjectMenu } from './project-menu';
import { archiveEach, startUsual, type Deps } from './session-actions';

export interface PlaceAsked {
  readonly path: string;
  readonly projectId?: string | undefined;
  /** The project, for its group: its own actions are offered, and it is not hidden as a folder. */
  readonly project?: Project | undefined;
  /** The sessions listed there. */
  readonly sessions: readonly Session[];
  readonly live: Readonly<Record<string, LiveState>>;
}

interface Item {
  readonly id: string;
  readonly title: string;
  readonly detail?: string;
  readonly run: () => unknown;
}

const isRunning = ({ live }: Pick<PlaceAsked, 'live'>, id: string): boolean => live[id]?.exited === false;

/** A Claude worktree: <repo>/.claude/worktrees/<name>. */
const WORKTREE = /[\\/]\.claude[\\/]worktrees[\\/]/;

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;

function startItems(deps: Deps, { path, projectId }: PlaceAsked): Item[] {
  const at = { ...(projectId ? { projectId } : {}), folder: path };
  return [
    { id: 'new-here', title: 'New session here…', run: () => deps.navigation.open('sessions.new', at) },
    { id: 'new-usual', title: 'New session, as usual', run: () => startUsual(deps, { projectPath: path, ...(projectId ? { projectId } : {}) }) },
  ];
}

function scheduleItems(deps: Deps, { path, projectId }: PlaceAsked): Item[] {
  if (!deps.link.has('list-schedules')) return [];
  const shown = (): void => (projectId ? deps.navigation.open('schedules.project', { projectId, folder: path }) : deps.navigation.open('schedules.all', {}));
  const made = (): void => (projectId ? deps.navigation.open('schedules.edit-project', { projectId }) : deps.navigation.open('schedules.edit', { focusOn: { cwd: path } }));
  return [
    { id: 'schedules', title: 'Scheduled tasks', run: shown },
    { id: 'new-schedule', title: 'New scheduled task…', run: made },
  ];
}

function folderItems(deps: Deps, asked: PlaceAsked): Item[] {
  const { path, projectId } = asked;
  const tasks = projectId && deps.link.has('list-project-tasks') ? [{ id: 'tasks', title: 'Tasks', run: () => deps.navigation.open('tasks.list', { projectId, folder: path }) }] : [];
  const settings = deps.link.has('set-folder-settings') ? [{ id: 'folder-settings', title: 'Folder settings…', run: () => deps.navigation.open('settings.folder', { ...(projectId ? { projectId } : {}), folder: path }) }] : [];
  return [...tasks, ...scheduleItems(deps, asked), ...settings];
}

async function archiveAll(deps: Deps, asked: PlaceAsked, sessions: readonly Session[]): Promise<void> {
  const title = `Archive all ${plural(sessions.length, 'session')} in ${shortProjectPath(asked.path)}?`;
  if (await deps.dialogs.confirm({ title, text: 'A running one is stopped first.', yes: 'Archive', danger: true })) await archiveEach(deps, sessions, (id) => isRunning(asked, id));
}

/** The older ones of a list, which "+ N older" holds back. */
export async function archiveOlder(deps: Deps, sessions: readonly Session[], live: PlaceAsked['live']): Promise<void> {
  const left = sessions.filter((session) => !session.archived);
  const title = `Archive all ${plural(left.length, 'older session')}?`;
  if (left.length && (await deps.dialogs.confirm({ title, text: 'A running one is stopped first.', yes: 'Archive', danger: true }))) await archiveEach(deps, left, (id) => isRunning({ live }, id));
}

/** "Add Folder": its sessions show in the lists; a hidden one shows again. */
export async function addSessionFolder(deps: Deps): Promise<void> {
  const path = await pickFolder(deps.link, deps.dialogs);
  if (path === null) return;
  await attempt(deps.dialogs, () => deps.link.computer('add-project', path));
  deps.reload();
}

async function hideFolder(deps: Deps, path: string): Promise<void> {
  const what = WORKTREE.test(path) ? 'worktree' : 'project';
  const title = `Hide ${what} "${shortProjectPath(path)}" from Axiboard?`;
  if (!(await deps.dialogs.confirm({ title, text: 'It leaves the lists. Session files are not deleted.', yes: 'Hide', danger: true }))) return;
  await attempt(deps.dialogs, () => deps.link.computer('remove-project', path));
  deps.reload();
}

function listItems(deps: Deps, asked: PlaceAsked): Item[] {
  const { path, project, sessions, live } = asked;
  const open = sessions.filter((session) => !session.archived && session.type !== 'terminal');
  const archive = open.length ? [{ id: 'archive-all', title: 'Archive all sessions…', run: () => archiveAll(deps, asked, open) }] : [];
  const add = { id: 'add-folder', title: 'Add a folder to the list…', detail: 'a hidden one shows again', run: () => addSessionFolder(deps) };
  if (project) return [...archive, add, { id: 'project', title: 'Project actions…', run: () => openProjectMenu(deps, project, live) }];
  // A project's folders have it in the project's settings.
  const web = { id: 'web', title: 'Copy the repository’s web address', run: () => copyRepoPage(deps, path) };
  return [...archive, web, add, { id: 'hide', title: WORKTREE.test(path) ? 'Hide worktree…' : 'Hide folder…', run: () => hideFolder(deps, path) }];
}

export const placeItems = (deps: Deps, asked: PlaceAsked): Item[] => [...startItems(deps, asked), ...folderItems(deps, asked), ...listItems(deps, asked)];

/** A group of a list of sessions, or of a page of cards: a folder's has its path, a project's its id. */
export interface GroupAsked {
  readonly path?: string | undefined;
  readonly projectId?: string | undefined;
}

/** What the list, or the page, knows. */
export interface GroupKnown {
  /** All of them, those its filters hide too. */
  readonly sessions: readonly Session[];
  readonly projects: readonly Project[];
  readonly live: PlaceAsked['live'];
}

/** The folder of a group, with all its sessions: "Archive all" is of every one, as on the desktop. */
function folderPlace(path: string, { sessions, projects, live }: GroupKnown): PlaceAsked {
  const own = sessions.filter((session) => folderOf(session, projects).key === path);
  return { path, projectId: own.map((session) => session.projectId).find(Boolean) ?? undefined, sessions: own, live };
}

function projectPlace(project: Project, { sessions, projects, live }: GroupKnown): PlaceAsked {
  return { path: project.root, projectId: project.id, project, sessions: sessions.filter((session) => projectOf(session, projects)?.id === project.id), live };
}

/** Opens the actions of a folder's or a project's group; undefined for a group of another kind, which only folds. */
export function groupActions(deps: Deps, group: GroupAsked, known: GroupKnown): (() => Promise<void>) | undefined {
  const { path } = group;
  if (path) return () => openPlaceMenu(deps, folderPlace(path, known));
  const project = known.projects.find((one) => one.id === group.projectId);
  return project ? () => openPlaceMenu(deps, projectPlace(project, known)) : undefined;
}

/** Asks which of the actions, and runs it. */
export async function openPlaceMenu(deps: Deps, asked: PlaceAsked): Promise<void> {
  const items = placeItems(deps, asked);
  const picked = await deps.dialogs.pick({ title: shortProjectPath(asked.path), choices: items.map(({ id, title, detail }) => ({ id, title, ...(detail ? { detail } : {}) })) });
  await items.find(({ id }) => id === picked)?.run();
}
