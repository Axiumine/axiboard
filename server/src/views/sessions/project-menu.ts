// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menu of one project, as the phone app's.
import { projectSessions, rollupState } from '@axiboard/shared/project-groups';
import type { LiveState, Project, Session } from '@axiboard/shared/remote/dto';
import { noticesFrom, sessionTitle, type Notices } from '@axiboard/shared/session-rows';
import { projectSnoozed, snoozeWakeDescription } from '@axiboard/shared/snooze';
import { scheduleMenuItems } from '../schedules/menu';
import { chooseBranch, chooseCwd, removeIcon, removeProject, renameProject, snooze, toggleStar, wake } from './project-actions';
import { chooseAccount } from '../projects/account';
import { chooseIcon, exportPlan, initGit } from './project-files';
import { stopAll, toggleDone } from './project-flows';
import { attachFolder, foldersMenu, newTrack, tracksMenu } from './project-parts';
import type { MenuItem } from './session-menu';
import { newLikeThis } from './like-this';
import { startUsual, type Deps } from './session-actions';

export interface ProjectMenuFacts {
  readonly live: Readonly<Record<string, LiveState>>;
  /** A session may wait for the user by a notice alone; none known without it. */
  readonly notices?: Notices;
  readonly git: boolean;
  readonly now: number;
}

/** The session of the project used last, which "New session like this one" goes by. */
function latestOf(project: Project): Session | undefined {
  const time = (session: Session): number => Date.parse(session.modified || session.created || '') || 0;
  return projectSessions(project).toSorted((a, b) => time(b) - time(a))[0];
}

/** The desktop's "New" in a project, its usual session, and one like the last. */
function newItems(deps: Deps, project: Project): MenuItem[] {
  const last = latestOf(project);
  const usual = (): Promise<void> => startUsual(deps, { projectPath: project.defaultCwd ?? project.root, projectId: project.id });
  return [{ id: 'new-usual', title: 'New session, as usual', run: usual }, ...(last ? [{ id: 'new-like', title: `New session like “${sessionTitle(last)}”`, run: () => newLikeThis(deps, last) }] : [])];
}

function openItems(deps: Deps, project: Project): MenuItem[] {
  const at = { projectId: project.id };
  return [
    { id: 'overview', title: 'Open overview', run: () => deps.navigation.open('overview.main', at) },
    { id: 'sessions', title: 'Sessions', run: () => deps.navigation.open('sessions.project', at) },
    { id: 'plan', title: 'Plan', run: () => deps.navigation.open('plan.plan', at) },
    { id: 'todos', title: 'Todos', run: () => deps.navigation.open('plan.todos', at) },
    { id: 'new-session', title: 'New session…', run: () => deps.navigation.open('sessions.new', at) },
    ...newItems(deps, project),
    ...(deps.link.has('start-squad') ? [{ id: 'squad', title: 'New squad…', run: () => deps.navigation.open('sessions.squad', at) }] : []),
    // The dot says the note has something written, as the one on the desktop's Note button.
    { id: 'note', title: project.hasNote ? 'Note ●' : 'Note', run: () => deps.navigation.open('sessions.note', at) },
    ...(deps.link.has('save-project-brief') ? [{ id: 'brief', title: 'Brief (CLAUDE.md)', run: () => deps.navigation.open('sessions.brief', at) }] : []),
    ...scheduleMenuItems(deps, { path: project.root, projectId: project.id }),
    ...(deps.link.has('list-project-tasks') ? [{ id: 'tasks', title: 'Tasks', run: () => deps.navigation.open('tasks.list', { ...at, folder: project.root }) }] : []),
  ];
}

function changeItems(deps: Deps, project: Project): MenuItem[] {
  return [
    { id: 'settings', title: 'Project settings', run: () => deps.navigation.open('projects.settings', { projectId: project.id }) },
    { id: 'rename', title: 'Rename…', run: () => renameProject(deps, project) },
    { id: 'new-track', title: 'New track…', run: () => newTrack(deps, project) },
    ...(project.tracks.length ? [{ id: 'tracks', title: 'Tracks…', run: () => tracksMenu(deps, project) }] : []),
    { id: 'attach', title: 'Attach a folder…', run: () => attachFolder(deps, project) },
    ...(project.folders.length ? [{ id: 'folders', title: 'Attached folders…', run: () => foldersMenu(deps, project) }] : []),
    { id: 'cwd', title: 'Sessions start in…', run: () => chooseCwd(deps, project) },
    { id: 'branch', title: 'Worktree branches…', run: () => chooseBranch(deps, project) },
    ...(deps.link.has('get-claude-accounts') ? [{ id: 'account', title: 'Claude account…', run: () => chooseAccount(deps, project) }] : []),
    ...(deps.link.has('get-agent-landing-settings') ? [{ id: 'landing', title: 'Review before landing…', run: () => deps.navigation.open('landing.rules', { projectId: project.id }) }] : []),
    ...(deps.link.has('set-folder-settings') ? [{ id: 'folder-settings', title: 'Folder settings…', run: () => deps.navigation.open('settings.folder', { projectId: project.id, folder: project.root }) }] : []),
    ...(deps.link.has('import-project-icon') ? [{ id: 'icon', title: 'Icon from a file…', run: () => chooseIcon(deps, project) }] : []),
    ...(project.icon && deps.link.has('remove-project-icon') ? [{ id: 'remove-icon', title: 'Remove icon', run: () => removeIcon(deps, project) }] : []),
  ];
}

/** A finished project has none; one with a session that waits for input cannot be hidden. */
function snoozeItems(deps: Deps, project: Project, { live, notices = noticesFrom(null), now }: ProjectMenuFacts): MenuItem[] {
  if (project.status === 'done') return [];
  if (rollupState(projectSessions(project), { ...live }, notices) === 'attention') {
    const why = 'A session of this project waits for your input, so the project stays listed.';
    return [{ id: 'snooze', title: 'Snooze (needs input)', run: () => deps.dialogs.notice(why) }];
  }
  const asked = (title: string): MenuItem => ({ id: 'snooze', title, run: () => snooze(deps, project) });
  if (!projectSnoozed(project, now)) return [asked('Snooze…')];
  const title = `Wake now (wakes ${snoozeWakeDescription(String(project.snoozedUntil), new Date(now))})`;
  return [{ id: 'wake', title, run: () => wake(deps, project) }, asked('Snooze again…')];
}

function stateItems(deps: Deps, project: Project, facts: ProjectMenuFacts): MenuItem[] {
  const { live, git } = facts;
  const done = project.status === 'done';
  return [
    { id: 'star', title: project.starred ? 'Unstar' : 'Star', run: () => toggleStar(deps, project) },
    ...snoozeItems(deps, project, facts),
    { id: 'export', title: 'Export plan as Markdown…', run: () => exportPlan(deps, project) },
    ...(!git && deps.link.has('init-project-folder-git') ? [{ id: 'git', title: 'Initialize Git in the project folder', run: () => initGit(deps, project) }] : []),
    { id: 'stop-all', title: 'Stop all', run: () => stopAll(deps, project, live) },
    { id: 'done', title: done ? 'Reopen' : 'Mark as done', run: () => toggleDone(deps, project, live) },
    { id: 'remove', title: 'Remove project…', run: () => removeProject(deps, project) },
  ];
}

export const projectMenuOf = (deps: Deps, project: Project, facts: ProjectMenuFacts): MenuItem[] => [...openItems(deps, project), ...changeItems(deps, project), ...stateItems(deps, project, facts)];

/** Asks which of the project's actions, and runs it. */
export async function openProjectMenu(deps: Deps, project: Project, live: ProjectMenuFacts['live']): Promise<void> {
  const vcs = deps.link.has('get-project-vcs') ? await deps.link.request('get-project-vcs', project.id).catch(() => null) : null;
  const notices = noticesFrom(await deps.link.request('get-session-notices').catch(() => null));
  const items = projectMenuOf(deps, project, { live, notices, git: !!vcs?.git, now: Date.now() });
  const picked = await deps.dialogs.pick({ title: project.name, choices: items.map(({ id, title }) => ({ id, title })) });
  await items.find(({ id }) => id === picked)?.run();
}
