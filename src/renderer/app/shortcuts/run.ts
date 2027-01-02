// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What each command of Settings › Shortcuts does. A session's is the row of its
// menu, so it is done only where the menu offers it; the app's are the buttons
// of the sidebar, which only the main window has.
import { setListState } from '../../views/sidebar/list-view';
import type { CommandId } from '../../../common/shortcuts/commands';
import type { MenuItem } from '../../ui/menu-model';
import { showNewAgentMenu } from '../../views/agent-profiles/agent-changes';
import { askFromHere } from '../../views/agent-profiles/ask-command';
import { switchChatAndTerminal } from '../../views/chat/chat-mode';
import { askEdit } from '../../views/overview/edit/open-edits';
import { selectProject } from '../../views/projects/drawers-render';
import { E } from '../../views/projects/list-env';
import { sessionMenuItems } from '../../views/projects/menus-items';
import type { PProject } from '../../views/projects/types';
import { openListOver } from '../../views/sidebar/compact';
import { byIdInPage, queryInPage } from '../../views/sidebar/page-lookups';
import { withReveal } from '../../views/sidebar/reveal';
import { currentNavBack } from '../nav/nav-back';
import { currentPlace } from '../nav/current-place';
import { projectWindow, sessionWindow } from '../shell/window-mode';
import { closePane } from './close-pane';
import { newHere, newTerminal, openNewMenu, projectOf, startCli } from './new-here';

/** What a command does; false when there is nothing here to do it on. */
type Run = () => boolean | Promise<boolean>;

const onScreen = (el: HTMLElement | null): el is HTMLElement => !!el && el.getClientRects().length > 0;

/** A row of the session's menu; one with a submenu, its first row. */
const inSession =
  (label: RegExp): Run =>
  () => {
    const place = currentPlace();
    if (place?.kind !== 'session') return false;
    const row = sessionMenuItems(place.session).find((item: MenuItem) => label.test(String(item.label)));
    const first = row?.submenu?.[0] || row;
    if (!first?.onClick) return false;
    first.onClick();
    return true;
  };

const forSession =
  (run: (sessionId: string) => unknown): Run =>
  () => {
    const place = currentPlace();
    if (place?.kind !== 'session') return false;
    run(place.session.sessionId);
    return true;
  };

const inProject = (run: (project: PProject) => boolean) => (): boolean => {
  const project = projectOf(currentPlace());
  return project ? run(project) : false;
};

/** What is always there for a project: its forms, its note. */
const forProject = (open: (project: PProject) => unknown): Run =>
  inProject((project) => {
    open(project);
    return true;
  });

const click = (button: HTMLElement | null): boolean => {
  button?.click();
  return !!button;
};

/** A tab of the project where the user is. */
export const goToProjectTab = (tab: string): (() => boolean) =>
  inProject((project) => {
    // A project's own window has a strip of its own.
    const button = (): HTMLElement | null => queryInPage(`.ws-tab[data-tab="${tab}"], .ws-window-tab-btn[data-window-tab="${tab}"]`);
    // No page of the project on screen: it opens on the tab, or, for its sessions, on the one it was left on.
    if (!onScreen(button()) && !projectWindow() && !sessionWindow()) {
      withReveal('selectProject', selectProject)(project.id, tab === 'session' ? {} : { tab });
      if (tab !== 'session') return true;
    }
    return click(button());
  });

/** The Overview of the project where the user is, open for editing. A tab's own window moves to it, unless the Overview has a window too, which then does it. */
const editOverview = forProject(async (project) => {
  if (projectWindow()) {
    if (await window.api.askTabWindow('overview', { op: 'edit-overview' }, [])) return;
    queryInPage('.ws-window-tab-btn[data-window-tab="overview"]')?.click();
  } else goToProjectTab('overview')();
  askEdit(project.id);
});

const inMainWindow =
  (run: Run): Run =>
  () =>
    !projectWindow() && !sessionWindow() && run();

/** The Projects tab, on one of the two views of its list. */
const pressList = (view: 'projects' | 'sessions') => (): boolean => {
  setListState({ view });
  return openListOver('projects') || click(queryInPage('.sidebar-tab[data-tab="projects"]'));
};

const press = (selector: string): Run => inMainWindow(() => click(queryInPage(selector)));

const sidebarHidden = (): boolean => !!byIdInPage('sidebar')?.classList.contains('collapsed');

/** Whether the sidebar is in a window of its own. */
export const sidebarIsAway = (): boolean => (byIdInPage('sidebar')?.ownerDocument ?? document) !== document;

/** The list of a tab, as its button in the strip has it: over the page while the sidebar is compact. */
const pressTab = (tab: string): Run => inMainWindow(() => openListOver(tab) || click(queryInPage(`.sidebar-tab[data-tab="${tab}"]`)));

/** The Agents tab and, on it, the menu of what a new agent starts from. */
function newAgent(): boolean {
  const button = queryInPage('.agp-new-agent');
  if (!button || !pressTab('agents')()) return false;
  void showNewAgentMenu(button);
  return true;
}

const searchField = (): HTMLElement | undefined => [queryInPage('.ax-search'), queryInPage('.ovp-search-input'), byIdInPage('search-input')].find(onScreen);

function search(): boolean {
  // A compact sidebar has its field in the list that opens over the page.
  const field = searchField() ?? (openListOver() ? searchField() : undefined);
  if (!field) return false;
  if (field.ownerDocument !== document) void window.api.focusSidebarWindow();
  field.focus();
  return true;
}

/** Run where they always were: the main process (a new untitled file), the shell's keys, the chat's, the palette's and the improver's; and the one that lasts for as long as its keys are held (install.ts). */
export const RUN_ELSEWHERE: readonly CommandId[] = ['new-untitled-file', 'session-overview', 'previous-session', 'next-session', 'previous-prompt', 'next-prompt', 'commands', 'improve-prompt', 'command-palette', 'dictate'];

export const RUN: Partial<Record<CommandId, Run>> = {
  new: newHere,
  'new-menu': openNewMenu,
  'new-project': inMainWindow(() => {
    E.showNewProjectDialog();
    return true;
  }),
  'new-claude-session': () => startCli('claude'),
  'new-codex-session': () => startCli('codex'),
  'new-opencode-session': () => startCli('opencode'),
  'new-terminal': newTerminal,

  'ask-agent': askFromHere,
  'chat-terminal': forSession(switchChatAndTerminal),
  'split-right': inSession(/^Split right$/),
  'split-down': inSession(/^Split down$/),
  'close-pane': forSession(closePane),
  fork: inSession(/^Fork$/),
  'session-window': inSession(/^(Open in new window|Show window)$/),
  stop: inSession(/^Stop$/),
  rename: inSession(/^Rename…$/),
  star: inSession(/^(Pin|Unpin) session$/),
  archive: inSession(/^(Archive|Unarchive)$/),
  unread: inSession(/^Mark as unread$/),
  messages: inSession(/^View messages$/),

  'new-track': forProject((project) => E.promptNewTrack(project)),
  'new-schedule': forProject((project) => E.showScheduleDialog({ projectId: project.id, trackId: null, project })),
  'new-squad': forProject((project) => E.showSquadDialog(project)),
  'project-note': forProject((project) => E.openProjectNote(project)),
  'edit-overview': editOverview,

  'project-overview': goToProjectTab('overview'),
  'project-sessions': goToProjectTab('session'),
  'project-workboard': goToProjectTab('workboard'),
  'project-plan': goToProjectTab('plan'),
  'project-todos': goToProjectTab('todos'),
  'project-files': goToProjectTab('files'),
  'project-git': goToProjectTab('git'),

  // Its window, above the others: from any of the app's.
  voice: () => {
    void window.api.openVoiceWindow();
    return true;
  },
  // In a window of its own it is all there is to see.
  'toggle-sidebar': inMainWindow(() => !sidebarIsAway() && click(byIdInPage(sidebarHidden() ? 'sidebar-expand-btn' : 'sidebar-collapse-btn'))),
  'detach-sidebar': press('#sidebar-detach-btn'),
  'tab-sessions': inMainWindow(pressList('sessions')),
  'tab-projects': inMainWindow(pressList('projects')),
  'tab-agents': pressTab('agents'),
  'new-agent': inMainWindow(newAgent),
  'tab-plans': press('.sidebar-tab[data-tab="plans"]'),
  'tab-files': pressTab('memory'),
  'tab-stats': press('.sidebar-tab[data-tab="stats"]'),
  search: inMainWindow(search),
  notifications: press('#notifications-btn'),
  'task-manager': press('#task-manager-tab'),
  settings: press('#global-settings-btn'),
  back: () => currentNavBack()?.goBack() ?? false,
};
