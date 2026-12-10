// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// --- Session Overview: the groups' + and ⋯ ---
// When the Session Overview (overview.ts) groups its cards by folder or by
// project, each group's header gets a + (a new session in that group) and a ⋯
// (the group's menu); a right click on the header opens the same menu as ⋯.
// Groups of the other kinds (CLI, kind, pinned, status, period, "No project",
// and the single group of no grouping) get neither.
//
//   folder (a worktree too)  + the New session popover of the folder (on screen)
//                            ⋯ New session… (the same popover), Run project
//                              task / Set up project tasks (the task popover,
//                              under the ⋯), the folder's scheduled tasks or
//                              New scheduled task…, Folder settings, Archive
//                              all sessions… (asks first); for a worktree also
//                              Hide worktree (asks first)
//   project                  + the project's New session menu
//                            ⋯ the project's right-click menu, New session included
//
// A folder's header also has, beside its name, the button to its repository's
// page (repo-web-link.ts), when the repository has one.
//
// A session started from them shows on the page, in its group, in focus: the
// page adopts the sessions that start while it is open (overview.ts,
// showSession), and the session's folder or project is its group's.
//
// This was the classic script session-overview-groups.js (R18b).
// Its names are page globals only in the tests' worlds (testing/page-names/views/overview/groups.ts);
// it registered nothing at load. overview.ts calls
// decorateOverviewGroupHeader on every draw of a group's header, through a typeof
// guard.
//
// The buttons are React (GroupParts.tsx). A group's header is a React root of
// overview.ts already (paintOverviewGroupHeader renders the arrow, the name and
// the count into it), and a root's container takes only its own children, so
// the + and ⋯ are a root of their own: decorateOverviewGroupHeader appends, once,
// a `span.ov-group-actions` after what the header's root drew and renders the
// buttons into it. The header ends up as the classic script left it: arrow,
// name (with the repository's button placed after it by placeRepoWebLink, which
// is no React node and survives the header's re-renders), count, actions. The
// header's right click is a listener on the header, like the click that folds the
// group (overview.ts): the header's root has no props to carry it. The actions are
// shown or hidden on every draw through `hidden` on their span, which React does
// not render.
//
// What it used as page globals it imports (R23d, R23g): findTreeProject from the
// project helpers, openSettingsViewer from the Settings page (its reveal wraps it)
// and placeRepoWebLink from the project env's island, all read when a function
// runs. The calls between this module's own functions go through `own`, at call
// time, so one that a test replaced is the one that runs.
// Nothing here runs before the page draws.
import { createElement } from 'react';
import { mountIsland } from '../../app/mount';
import { PICONS, ICONS } from '../../ui/icons';
import { showContextMenu } from '../../ui/context-menu';
import { projectHelpers } from '../projects/helpers-island';
import { newSessionItems, projectMenuItems } from '../projects/menus-items';
import { repoWebLinks } from '../project-env/island';
import { scheduleMenuItems, schedulesForFolder } from '../schedules/schedules-model';
import { showScheduleDialog } from '../schedules/ScheduleDialog';
import { settingsMain } from '../settings/SettingsPanel';
import { archiveFolderSessions, hideWorktree } from '../sidebar/sessions/actions';
import { findProject, runningTaskCount, showTaskPopover } from '../task-runner/task-runner';
import { OV_WORKTREE_PATH } from './overview';
import { overviewFolderFor, showOverviewNewSessionPopover } from './panel';
import { GroupActions } from './GroupParts';

// ---- Types ----

/** A group of the page (the fields these functions read). */
interface OverviewGroupLike {
  key?: string;
  label?: string;
  kind?: string;
  path?: string;
  projectId?: string;
}

interface MenuItem {
  label?: string;
  icon?: string;
  hint?: string;
  sep?: boolean;
  submenu?: MenuItem[];
  onClick?: () => unknown;
  [key: string]: unknown;
}

/** A folder's entry in the Sessions lists, or one made up for it (the fields these functions read). */
interface FolderLike {
  hasTaskFile?: boolean;
  taskError?: unknown;
  [key: string]: unknown;
}

interface ProjectLike {
  [key: string]: unknown;
}

// ---- What other areas make at install, read when a function runs ----

/** The project of the page with this id (the project helpers' findTreeProject). */
const findTreeProject = (id: string): ProjectLike | null | undefined => projectHelpers().findTreeProject(id) as unknown as ProjectLike | null | undefined;
/** newSessionItems with the one argument the classic script gave it (a project's own menu, no track). */
const newSessionMenu = (project: ProjectLike): MenuItem[] => (newSessionItems as unknown as (project: ProjectLike) => MenuItem[])(project);

// ---- State ----

// A header -> the group it was drawn for last: a header outlives a draw, its group does not.
export const ovGroupOfHeader = new WeakMap<Element, OverviewGroupLike>();

/** Folder groups with a folder, and project groups, have a + and a ⋯. */
export function overviewGroupHasActions(group: OverviewGroupLike | undefined): boolean {
  if (group?.kind === 'folder') return !!group.path;
  if (group?.kind === 'project') return !!group.projectId;
  return false;
}

/** A folder group's entry in the Sessions lists (its tasks too), or one made up for it. */
export function overviewGroupFolder(group: OverviewGroupLike): FolderLike {
  const path = group.path as string;
  return (findProject(path) as unknown as FolderLike | null) || (overviewFolderFor(path) as FolderLike);
}

/** The + of a group: a new session in its folder, or in its project. */
export function overviewGroupNew(group: OverviewGroupLike | undefined, anchor: Element): void {
  if (!group || !own.overviewGroupHasActions(group)) return;
  if (group.kind === 'folder') {
    showOverviewNewSessionPopover(own.overviewGroupFolder(group), anchor);
    return;
  }
  const project = findTreeProject(group.projectId as string);
  if (project) showContextMenu(newSessionMenu(project), { anchor });
}

/** The ⋯ of a group (and its right click). `anchor` is the ⋯, which the popovers its items open hang from. */
export function overviewGroupMenuItems(group: OverviewGroupLike | undefined, anchor: Element): MenuItem[] {
  if (!group || !own.overviewGroupHasActions(group)) return [];
  if (group.kind === 'project') {
    const project = findTreeProject(group.projectId as string);
    return project ? (projectMenuItems(project as never) as unknown as MenuItem[]) : [];
  }
  const path = group.path as string;
  const folder = own.overviewGroupFolder(group);
  const tasksRunning = runningTaskCount(folder as never);
  const schedules = schedulesForFolder(path);
  const items: MenuItem[] = [
    { label: 'New session…', icon: PICONS.plus(14), onClick: () => showOverviewNewSessionPopover(folder, anchor) },
    {
      label: folder.hasTaskFile || folder.taskError ? 'Run project task' : 'Set up project tasks',
      icon: PICONS.play(14),
      hint: tasksRunning ? `${tasksRunning} running` : '',
      onClick: () => showTaskPopover(folder as never, anchor as HTMLElement),
    },
    // As the Sessions list's clock: none yet goes straight to the dialog.
    schedules.length
      ? { label: 'Scheduled tasks', icon: PICONS.clock(14), hint: String(schedules.length), submenu: scheduleMenuItems(schedules as never, { cwd: path }) as unknown as MenuItem[] }
      : { label: 'New scheduled task…', icon: PICONS.clock(14), onClick: () => showScheduleDialog({ cwd: path }) },
    { label: 'Folder settings', icon: ICONS.gear(14), onClick: () => settingsMain()?.openSettingsViewer('project', path) },
    { sep: true },
    { label: 'Archive all sessions…', icon: ICONS.archive(14), onClick: () => archiveFolderSessions(path) },
  ];
  if (OV_WORKTREE_PATH.test(path)) items.push({ label: 'Hide worktree', icon: PICONS.x(14), onClick: () => hideWorktree(path) });
  return items;
}

/** Give a group's header its + and ⋯ (once), shown for the groups that have them. */
export function decorateOverviewGroupHeader(header: HTMLElement, group: OverviewGroupLike): void {
  ovGroupOfHeader.set(header, group);
  let actions = header.querySelector<HTMLElement>('.ov-group-actions');
  if (!actions) {
    const groupNow = (): OverviewGroupLike | undefined => ovGroupOfHeader.get(header);
    actions = document.createElement('span');
    actions.className = 'ov-group-actions';
    mountIsland(actions, createElement(GroupActions, {
      newIcon: PICONS.plus(12),
      moreIcon: PICONS.dots(12),
      onNew: button => own.overviewGroupNew(groupNow(), button),
      onMore: button => showContextMenu(own.overviewGroupMenuItems(groupNow(), button), { anchor: button }),
    }), { sync: true });
    header.appendChild(actions);
    const placed = actions;
    header.addEventListener('contextmenu', e => {
      const more = placed.querySelector('.ov-group-more') as HTMLElement;
      const items = own.overviewGroupMenuItems(groupNow(), more);
      if (!items.length) return;
      e.preventDefault();
      showContextMenu(items, { x: e.clientX, y: e.clientY });
    });
  }
  actions.hidden = !own.overviewGroupHasActions(group);
  // A folder's group: the way to its repository's page, beside the name.
  repoWebLinks().placeRepoWebLink?.(header.querySelector('.ov-group-name'), group.kind === 'folder' ? group.path as string : '');
}

// ---- The page globals of the tests' worlds (testing/page-names) ----

/** Every function the classic script declared, as the page global it was. */
const functions = {
  overviewGroupHasActions, overviewGroupFolder, overviewGroupNew, overviewGroupMenuItems, decorateOverviewGroupHeader,
};

type GroupsPage = typeof functions;

/** The functions the calls between them go through: a test's world replaces one by assigning its name (testing/page-names). */
const own: GroupsPage = { ...functions };

/** The constant the classic script declared. */
const constants = { ovGroupOfHeader };

/** What the tests' page names publish (testing/page-names/views/overview): the functions, the table the calls between them go through, and the constants. */
export const overviewGroupsPage = { functions, calls: own, constants };
