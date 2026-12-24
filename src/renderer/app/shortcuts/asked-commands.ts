// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A command of the app the main process asks this window for
// (src/main/app/app-commands.ts, which says what may be asked): what the
// command palette runs, where the palette has it, or a place it goes to. The
// answer is false when there was nothing here to do it on. Asked for by name
// and not by its keys, a command opens what it names and never closes it.
import type { AppCommand, ProjectTab } from '../../../common/shortcuts/app-commands';
import type { CommandId } from '../../../common/shortcuts/commands';
import { isSessionOverviewOpen } from '../../views/overview/overview';
import { paletteCommands } from '../../views/palette/palette-commands';
import { openSettingsPage } from '../../views/palette/settings-commands';
import { openCommandPalette } from '../../views/project-files/quick-open';
import { tabWithRepo } from '../../views/project-page/vcs-presence';
import { selectProject } from '../../views/projects/drawers-render';
import { byIdInPage, queryInPage } from '../../views/sidebar/page-lookups';
import { withReveal } from '../../views/sidebar/reveal';
import { currentPlace } from '../nav/current-place';
import { openInApp } from '../shell/open-in-app';
import { app, openSessions, sessionMap } from '../shell/state';
import { DIALOGS } from './bindings';
import { projectOf } from './new-here';
import { projectTab } from './run';

const isExpanded = (button: string) => (): boolean => byIdInPage(button)?.getAttribute('aria-expanded') === 'true';

/** The commands whose keys also close what they opened, and whether it is open. */
const IS_OPEN: Partial<Record<CommandId, () => boolean>> = {
  'session-overview': isSessionOverviewOpen,
  commands: isExpanded('command-catalog-btn'),
  notifications: isExpanded('notifications-btn'),
};

const hasSessions = (): boolean => openSessions.size > 0;

/** What the palette always lists, and the page may have nothing for. */
const HAS: Partial<Record<CommandId, () => boolean>> = { 'previous-session': hasSessions, 'next-session': hasSessions };

async function runCommand(id: CommandId): Promise<boolean> {
  // The palette does not list itself.
  if (id === 'command-palette') {
    openCommandPalette();
    return true;
  }
  const command = paletteCommands().find(each => each.id === id);
  if (!command || HAS[id]?.() === false) return false;
  return IS_OPEN[id]?.() === true || await command.run() !== false;
}

/** The Git or the Mercurial tab of a project without such a repository: the other would open in its place, which is not what was asked. */
const lacks = (projectId: string, tab: ProjectTab): boolean => tabWithRepo(projectId, tab) !== tab;

function goToProject(projectId: string, tab: ProjectTab | undefined): boolean {
  if (!app.cachedProjectTree.projects.some(({ id }) => id === projectId) || tab && lacks(projectId, tab)) return false;
  // With another tab of the sidebar the page would come on screen, and the window not know that the user is in it.
  if (app.activeTab !== 'projects') queryInPage<HTMLElement>('.sidebar-tab[data-tab="projects"]')?.click();
  // The Sessions tab is not one a project opens on: the page first, then its button.
  withReveal('selectProject', selectProject)(projectId, tab && tab !== 'session' ? { tab } : {});
  return tab !== 'session' || projectTab(tab)();
}

function goToTab(tab: ProjectTab): boolean {
  const project = projectOf(currentPlace());
  return !!project && !lacks(project.id, tab) && projectTab(tab)();
}

function goToSession(sessionId: string): boolean {
  if (!sessionMap().has(sessionId) && !openSessions.has(sessionId)) return false;
  openInApp({ kind: 'session', sessionId });
  return true;
}

export async function runAsked(asked: AppCommand): Promise<boolean> {
  if (document.querySelector(DIALOGS)) return false;
  switch (asked.kind) {
    case 'command': return runCommand(asked.id);
    case 'project': return goToProject(asked.projectId, asked.tab);
    case 'tab': return goToTab(asked.tab);
    case 'session': return goToSession(asked.sessionId);
    case 'settings': return asked.page ? openSettingsPage(asked.page) : runCommand('settings');
  }
}
