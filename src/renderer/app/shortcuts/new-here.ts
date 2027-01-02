// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// New, for where the user is (nav/current-place.ts), and the + menu of that
// place. They do what the app's own buttons do: a session like the one in
// front is a split's "Like this session" without the split, a project's is the
// first row of its + menu, a file, a phase and a todo are those tabs' buttons.
// Each answers false when the place has nowhere to make it.
import { chooseWithKeys } from '../../ui/menu-keys';
import { closeContextMenu, openContextMenu } from '../../ui/context-menu';
import { lastInWindow, overlayTarget } from '../../ui/overlay-target';
import { menuClis } from '../../ui/utils';
import { closeNewSessionPopover } from '../../views/dialogs/new-session-popover';
import { currentFilesRoot, explorerNewEntry, filesState, selectedFolderOf } from '../../views/project-files/files-tab';
import { E, type LaunchPlace } from '../../views/projects/list-env';
import { showNewSessionMenu } from '../../views/projects/menus-items';
import type { PProject, PSession } from '../../views/projects/types';
import { splitSpecFor, splitTargetFor } from '../../views/split/session-split';
import { currentPlace } from '../nav/current-place';
import { pageElement } from '../shell/state';
import type { Place } from '../nav/current-place';

/** The project the place is in, or null. */
export function projectOf(place: Place | null): PProject | null {
  if (place?.kind === 'project') return place.project;
  return place?.kind === 'session' ? (E.projectForSession(place.session)?.project ?? null) : null;
}

/** Where the place's + menu starts things: its project's folder, or the session's when it is in none. */
function targetOf(place: Place | null): LaunchPlace | null {
  const project = projectOf(place);
  if (project) return E.launchTargetFor(project, null);
  return place?.kind === 'session' ? splitTargetFor(place.session) : null;
}

/** A session of a CLI with the folder's defaults, as its row of the + menu starts it. */
export function startCli(cli: string): boolean {
  const target = targetOf(currentPlace());
  if (target) void E.resolveDefaultSessionOptions(target).then((options) => E.launchNewSession(target, { ...options, runtime: cli }));
  return !!target;
}

export function newTerminal(): boolean {
  const target = targetOf(currentPlace());
  if (target) E.launchTerminalSession(target);
  return !!target;
}

async function newSessionLike(session: PSession): Promise<void> {
  if (session.type === 'terminal') {
    E.launchTerminalSession({ ...splitTargetFor(session), ...(session.otherCli && { otherCli: session.otherCli }) });
    return;
  }
  const { project, options } = await splitSpecFor(session);
  E.launchNewSession(project, options);
}

type FilesProject = Parameters<typeof currentFilesRoot>[0];

function pressAdd(id: string): boolean {
  const button = document.getElementById(id);
  button?.click();
  return !!button;
}

/** What New makes on a project's tab, where it is not a session. */
const ON_TAB: Record<string, ((project: PProject) => boolean) | undefined> = {
  files: (project) => {
    const files: FilesProject = project;
    const root = currentFilesRoot(files);
    void explorerNewEntry(files, root, selectedFolderOf(filesState(files, root)), 'file');
    return true;
  },
  // A plan that can only be read has no button.
  plan: () => pressAdd('plan-phase-add'),
  todos: () => pressAdd('plan-todo-add'),
};

/** The first row of the + menu. */
function usualSession(): boolean {
  const [first = 'claude'] = menuClis();
  return startCli(first);
}

export function newHere(): boolean {
  const place = currentPlace();
  if (place?.kind === 'project') return (ON_TAB[place.tab] ?? usualSession)(place.project);
  if (place?.kind === 'session') void newSessionLike(place.session);
  else if (place) E.showNewProjectDialog();
  return !!place;
}

/** Under the page's New session button or the session's header, else at the top of the page the user is in. */
function menuAnchor(): HTMLElement {
  const sidebar = lastInWindow();
  const shown = sidebar ? undefined : [...document.querySelectorAll<HTMLElement>('#ws-new, #terminal-header')].find((el) => el.getClientRects().length > 0);
  if (shown) return shown;
  const { left, top } = sidebar ? { left: 0, top: 0 } : pageElement('main').getBoundingClientRect();
  const corner = { left: left + 12, top: top + 12, bottom: top + 12 };
  // Never attached: it only says where the menu goes.
  return Object.assign(document.createElement('span'), { getBoundingClientRect: () => corner });
}

export function openNewMenu(): boolean {
  const place = currentPlace();
  const project = projectOf(place);
  if (project) {
    showNewSessionMenu(project, null, menuAnchor());
    chooseWithKeys(openContextMenu, closeContextMenu);
  } else if (place?.kind === 'session') {
    E.showNewSessionPopover(splitTargetFor(place.session), menuAnchor());
    const { body } = overlayTarget('menu');
    chooseWithKeys(() => body.querySelector('.new-session-popover'), closeNewSessionPopover);
  }
  return !!project || place?.kind === 'session';
}
