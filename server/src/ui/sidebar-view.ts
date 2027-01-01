// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the side bar shows beyond the projects and their sessions: how they are grouped, what is set aside, folded or held
// back, the notifications not read, the branches, the marks of the rows, and the order its rows keep.
import { GROUP_MODES, type GroupMode } from '@axiboard/shared/drawer-groups';
import { isList } from '@axiboard/shared/is-record';
import { fieldsOf } from '@axiboard/shared/quota-bars';
import { projectOf } from '@axiboard/shared/session-places';
import { useRef, useState } from 'react';
import type { Link } from '../link/link';
import { useBranches } from './branches';
import { useRunningTasks } from './sidebar-tasks';
import { useLoaded, useShell } from './hooks';
import { isCurrent, type LiveSessions } from './live-sessions';
import { preference, usePreference } from './preferences';
import { useFileConflicts, useHandoffs, useListSettings } from './session-marks';
import { createOrder, type SidebarView } from './sidebar-marks';
import { sessionsOf } from './sidebar-model';

/** What is folded away: the ids of projects, 'others' and folders; "+folder:…" for a folder opened by hand. */
export const FOLDED = preference<readonly string[]>('sidebar.folded', [], (stored) => (isList(stored) ? stored.filter((id): id is string => typeof id === 'string') : undefined));

/** How the sessions of a project are grouped, as the desktop's choice beside its search. */
export const SIDE_GROUP = preference<GroupMode>('sidebar.group', 'time', (stored) => GROUP_MODES.find(([mode]) => mode === stored)?.[0]);

async function readLater(link: Link): Promise<string[]> {
  if (!link.has('get-sessions-later')) return [];
  const later = await link.request('get-sessions-later');
  return later.isOn ? Object.keys(later.bySession) : [];
}

/** "Number of Unread Notifications", which the user may turn off in Settings › Notifications. */
async function numberShown(link: Link): Promise<boolean> {
  if (!link.has('get-global-settings')) return true;
  const { values } = await link.request('get-global-settings');
  return values.notificationsNumber !== false;
}

async function readUnread(link: Link): Promise<number> {
  if (!link.has('get-notifications') || !(await numberShown(link))) return 0;
  // The computer's own count, as the window's: what another device sent it is in it.
  const page = await link.computer('get-notifications', 'unread');
  return page.counts.unread;
}

/** Undefined when the engine's answer carries no list: the rows then have no pull requests. */
const readPulls = async (link: Link): Promise<SidebarView['pulls'] | undefined> => (link.has('get-session-pull-requests') ? (await link.request('get-session-pull-requests')).bySession : {});

/** How many scheduled tasks each folder of no project has on: the clock on its row. */
async function readSchedules(link: Link): Promise<ReadonlyMap<string, number>> {
  const counts = new Map<string, number>();
  if (!link.has('list-schedules')) return counts;
  for (const schedule of [await link.request('list-schedules')].flat()) {
    const { enabled, projectId, cwd } = fieldsOf(schedule);
    if (enabled === true && !projectId && typeof cwd === 'string') counts.set(cwd, (counts.get(cwd) ?? 0) + 1);
  }
  return counts;
}

/** The folders of the sessions of projects that are not their project's root: a worktree or an attached folder. */
function otherFolders(data: LiveSessions): string[] {
  const roots = new Map(data.projects.map((project) => [project.id, project.root]));
  return sessionsOf(data).flatMap((session) => {
    const root = roots.get(projectOf(session, data.projects)?.id ?? '');
    return root !== undefined && session.projectPath !== root ? [session.projectPath] : [];
  });
}

export interface SideView {
  readonly view: SidebarView;
  /** Folds a project, "Other sessions" or a folder away, or shows it again. */
  readonly fold: (key: string, folded: boolean) => void;
  /** Shows the older sessions under a head, or hides them again. */
  readonly older: (head: string) => void;
  /** Forgets the places the rows had: they are ordered anew. */
  readonly resort: () => void;
}

/** The marks of the rows: pull requests, the same-file warning, what continues what, and the clocks of the folders. */
function useMarks(): Pick<SidebarView, 'pulls' | 'conflicts' | 'continued' | 'schedules'> {
  const pulls = useLoaded('side-pulls', readPulls, ['session-pull-requests-changed']);
  const schedules = useLoaded('side-schedules', readSchedules, ['projects-changed']);
  const conflicts = useFileConflicts();
  const handoffs = useHandoffs();
  return { pulls: pulls.data ?? {}, conflicts, continued: new Set(Object.keys(handoffs)), schedules: schedules.data ?? new Map<string, number>() };
}

function useFolding(): Pick<SideView, 'fold'> & { folded: ReadonlySet<string> } {
  const [folded, setFolded] = usePreference(FOLDED);
  const fold = (key: string, on: boolean): void => {
    const others = folded.filter((id) => id !== key && id !== `+${key}`);
    // A folder folds by itself when it is stale: that it was opened is kept too.
    const opened = key.startsWith('folder:') ? [...others, `+${key}`] : others;
    setFolded(on ? [...others, key] : opened);
  };
  return { folded: new Set(folded), fold };
}

/**
 * The order the rows keep, until a re-sort. One taken from the lists of before a start is taken anew once they are of
 * now (live-sessions.ts), unless the user has moved in the side bar by then.
 */
function useOrder(): { order: SidebarView['order']; moved: () => void; resort: () => void } {
  const { link } = useShell();
  const ofNow = isCurrent(link);
  const used = useRef(false);
  const [kept, setKept] = useState(() => ({ order: createOrder(), ofNow }));
  if (kept.ofNow !== ofNow) setKept({ order: used.current ? kept.order : createOrder(), ofNow });
  const moved = (): void => {
    used.current = true;
  };
  return { order: kept.order, moved, resort: () => setKept({ order: createOrder(), ofNow }) };
}

export function useSidebarView(data: LiveSessions): SideView {
  const later = useLoaded('side-later', readLater, ['sessions-later-changed']);
  const unread = useLoaded('side-unread', readUnread, ['notifications-changed', 'global-settings-changed']);
  const branches = useBranches(otherFolders(data));
  const { folded, fold } = useFolding();
  const [group] = usePreference(SIDE_GROUP);
  const settings = useListSettings();
  const marks = useMarks();
  const tasks = useRunningTasks(data.projects);
  const { order, moved, resort } = useOrder();
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  const view: SidebarView = { later: new Set(later.data), folded, unread: unread.data ?? 0, branches, order, group, limits: { visibleCount: settings.visibleCount, maxAgeDays: settings.maxAgeDays }, older: opened, messages: settings.messages, tasks, moved, ...marks };
  const older = (head: string): void => setOpened((was) => new Set(was.has(head) ? [...was].filter((other) => other !== head) : [...was, head]));
  return { view, fold, older, resort };
}
