// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A command of the app the main process asks this window for
// (src/main/app/app-commands.ts, which says what may be asked): what the
// command palette runs, where the palette has it, or a place it goes to. The
// answer is false when there was nothing here to do it on. Asked for by name
// and not by its keys, a command opens what it names and never closes it.
//
// The user may never have asked for it: a command that was misheard comes here
// too. So it is looked at first, and begun only when it can be done at once,
// starting nothing and asking nothing (isThere, leavesUnsaved). After a false,
// nothing happens.
import type { AppCommand, AppCommandDone, AskedAppCommand, ProjectTab } from '../../../common/shortcuts/app-commands';
import type { CommandId } from '../../../common/shortcuts/commands';
import { getOrderedOpenSessionIds } from '../../views/grid/grid-view';
import { isOverviewUnsaved } from '../../views/overview/edit/leave';
import { isSessionOverviewOpen } from '../../views/overview/overview';
import { paletteCommands } from '../../views/palette/palette-commands';
import { openSettingsPage } from '../../views/palette/settings-commands';
import { filesRoots, filesUi, openFileInProjectEditor } from '../../views/project-files/files-tab';
import { openCommandPalette } from '../../views/project-files/quick-open';
import { refreshVcs, tabWithRepo } from '../../views/project-page/vcs-presence';
import { selectProject } from '../../views/projects/drawers-render';
import { projectHelpers } from '../../views/projects/helpers-island';
import type { PProject, PSession } from '../../views/projects/types';
import { projectHasOpenSessions } from '../../views/sessions-tab/sessions-tab';
import { byIdInPage, queryInPage } from '../../views/sidebar/page-lookups';
import { withReveal } from '../../views/sidebar/reveal';
import { isSessionLive } from '../../views/stopped-session/stopped-session';
import { currentPlace } from '../nav/current-place';
import { planPanel } from '../shell/core';
import { openInApp } from '../shell/open-in-app';
import { loadProjects } from '../shell/projects';
import { app, openSessions, sessionMap } from '../shell/state';
import { sessionWindow } from '../shell/window-mode';
import { DIALOGS } from './bindings';
import { projectOf } from './new-here';
import { goToProjectTab, sidebarIsAway } from './run';

// ---- What is here to do it on ----

function sessionInFront(): PSession | null {
  const place = currentPlace();
  return place?.kind === 'session' ? place.session : null;
}

/** Whether there is an open session to go to, beside the one in front. A session's window has no others. */
const hasAnotherSession = (): boolean => !sessionWindow() && getOrderedOpenSessionIds().some((id) => id !== sessionInFront()?.sessionId);

/** Its window would start a stopped session again; one that has its window already is only shown. */
async function canHaveWindow(): Promise<boolean> {
  const id = sessionInFront()?.sessionId;
  return id !== undefined && (openSessions.get(id)?.shadow === true || (await isSessionLive(id)));
}

/** From the messages of a stopped session, the Chat and the Terminal would be another session's. */
const hasTerminalHere = (): boolean => openSessions.get(sessionInFront()?.sessionId ?? '')?.closed === false;

/** What the palette lists and the page may have nothing for, or could do only by starting or asking something. */
const CAN: Partial<Record<CommandId, () => boolean | Promise<boolean>>> = {
  'previous-session': hasAnotherSession,
  'next-session': hasAnotherSession,
  'session-window': canHaveWindow,
  'chat-terminal': hasTerminalHere,
  // The screen before may be another plan, which asks about the text of this one.
  back: () => !isOverviewUnsaved() && planPanel()?.isDirty() !== true,
};

/** Whether the project has the tab: what it has not, the page changes for another one, which is not what was asked. */
async function hasTab(project: PProject, tab: ProjectTab | undefined): Promise<boolean> {
  switch (tab) {
    case 'git':
    case 'hg':
      await refreshVcs(project, { force: true });
      return tabWithRepo(project.id, tab) === tab;
    case 'activity': {
      const settings = await window.api.getActivitySettings(project.id);
      return !('error' in settings) && settings.view && settings.index;
    }
    case 'session':
      return projectHasOpenSessions(project) || projectHelpers().projectTabSession(project) !== null;
    default:
      return true;
  }
}

/** One that has just been started, from here or from elsewhere, is in the lists of this window only once they are read again. */
async function sessionNamed(sessionId: string) {
  const known = () => sessionMap().get(sessionId) ?? openSessions.get(sessionId)?.session;
  if (!known() && (await isSessionLive(sessionId))) await loadProjects({ reason: 'sessions' });
  return known();
}

/** A stopped session of an agent shows its messages. A terminal has none: opened again, it would start again. */
async function canShow(sessionId: string): Promise<boolean> {
  const session = await sessionNamed(sessionId);
  if (session?.type !== 'terminal') return !!session;
  return !session.archived && isSessionLive(sessionId);
}

const projectNamed = (projectId: string): PProject | undefined => app.cachedProjectTree.projects.find(({ id }) => id === projectId);

type AskedFile = Extract<AppCommand, { kind: 'file' }>;

function isInProject({ projectId, folder }: AskedFile): boolean {
  const project = projectNamed(projectId);
  return !!project && filesRoots(project).some((root) => root.path === folder);
}

async function isThere(asked: AppCommand): Promise<boolean> {
  switch (asked.kind) {
    case 'command':
      return (await CAN[asked.id]?.()) ?? true;
    case 'settings':
      return true;
    case 'session':
      return canShow(asked.sessionId);
    case 'file':
      return isInProject(asked);
    default: {
      const project = asked.kind === 'tab' ? projectOf(currentPlace()) : projectNamed(asked.projectId);
      return !!project && hasTab(project, asked.tab);
    }
  }
}

/** Whether it would leave an Overview that is not saved: the user would be asked first, and answer once the command had been called undone. */
function leavesUnsaved(asked: AppCommand): boolean {
  if (asked.kind === 'command' || asked.kind === 'settings' || !isOverviewUnsaved()) return false;
  if (asked.kind === 'session' || asked.kind === 'file' || (asked.tab ?? 'overview') !== 'overview') return true;
  return asked.kind === 'project' && asked.projectId !== projectOf(currentPlace())?.id;
}

// ---- Doing it ----

const isExpanded = (button: string) => (): boolean => byIdInPage(button)?.getAttribute('aria-expanded') === 'true';

/** The commands whose keys also close what they opened, and whether it is open. */
const IS_OPEN: Partial<Record<CommandId, () => boolean>> = {
  'session-overview': isSessionOverviewOpen,
  commands: isExpanded('command-catalog-btn'),
  notifications: isExpanded('notifications-btn'),
};

/** The commands that are done in the sidebar, whichever window it is in. */
const IN_SIDEBAR = new Set<CommandId>(['tab-sessions', 'tab-projects', 'tab-agents', 'tab-plans', 'tab-files', 'tab-stats', 'search', 'notifications']);

async function runCommand(id: CommandId): Promise<AppCommandDone> {
  // The palette does not list itself.
  if (id === 'command-palette') {
    openCommandPalette();
    return true;
  }
  const command = paletteCommands().find((each) => each.id === id);
  if (!command || (IS_OPEN[id]?.() !== true && (await command.run()) === false)) return false;
  if (!IN_SIDEBAR.has(id) || !sidebarIsAway()) return true;
  await window.api.focusSidebarWindow();
  return 'in-sidebar';
}

/** The Sessions tab with nothing to show in the way it was left (the Chat, of terminals alone) gives way to the Overview. */
const showTab = (projectId: string, tab: ProjectTab): boolean => goToProjectTab(tab)() && (tab !== 'session' || projectHelpers().projectTab(projectId) === tab);

function goToProject(projectId: string, tab: ProjectTab | undefined): boolean {
  // With another tab of the sidebar the page would come on screen, and the window not know that the user is in it.
  if (app.activeTab !== 'projects') queryInPage('.sidebar-tab[data-tab="projects"]')?.click();
  // The Sessions tab is not one a project opens on: the page first, then its button.
  withReveal('selectProject', selectProject)(projectId, tab && tab !== 'session' ? { tab } : {});
  return tab !== 'session' || showTab(projectId, tab);
}

function goToTab(tab: ProjectTab): boolean {
  const project = projectOf(currentPlace());
  return !!project && showTab(project.id, tab);
}

function goToSession(sessionId: string): boolean {
  openInApp({ kind: 'session', sessionId });
  return true;
}

/** In the Files tab's editor, with its folder to the front, as Go to File does it. */
function goToFile({ projectId, folder, path }: AskedFile): boolean {
  const project = projectNamed(projectId);
  if (!project) return false;
  filesUi(project).root = folder;
  goToProject(projectId, 'files');
  void openFileInProjectEditor(project, path, { root: folder });
  return true;
}

async function go(asked: AppCommand): Promise<AppCommandDone> {
  switch (asked.kind) {
    case 'command':
      return runCommand(asked.id);
    case 'project':
      return goToProject(asked.projectId, asked.tab);
    case 'tab':
      return goToTab(asked.tab);
    case 'session':
      return goToSession(asked.sessionId);
    case 'file':
      return goToFile(asked);
    case 'settings':
      return asked.page ? openSettingsPage(asked.page) : runCommand('settings');
  }
}

/** The commands that go to a tab of the project the user is in: the same as asking for the tab. */
const TAB_OF: Partial<Record<CommandId, ProjectTab>> = {
  'project-overview': 'overview',
  'project-sessions': 'session',
  'project-workboard': 'workboard',
  'project-plan': 'plan',
  'project-todos': 'todos',
  'project-files': 'files',
  'project-git': 'git',
};

function asPlace(asked: AppCommand): AppCommand {
  const tab = asked.kind === 'command' ? TAB_OF[asked.id] : undefined;
  return tab ? { kind: 'tab', tab } : asked;
}

export async function runAsked(command: AskedAppCommand): Promise<AppCommandDone> {
  const asked = asPlace(command);
  const mayBegin = (): boolean => Date.now() <= command.until && !document.querySelector(DIALOGS) && !leavesUnsaved(asked);
  // Again after a look that took its time: the page may have changed under it.
  return mayBegin() && (await isThere(asked)) && mayBegin() && go(asked);
}
