// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the side bar shows beyond the projects and their sessions: what is set aside, what is folded, the notifications not
// read, the branches, and the order its rows keep.
import { isList } from '@axiboard/shared/is-record';
import { useState } from 'react';
import type { Link } from '../link/link';
import { useBranches } from './branches';
import { useLoaded } from './hooks';
import type { LiveSessions } from './live-sessions';
import { preference, usePreference } from './preferences';
import { createOrder, type SidebarView } from './sidebar-marks';
import { sessionsOf } from './sidebar-model';

/** The projects whose sessions are folded away. */
export const FOLDED = preference<readonly string[]>('sidebar.folded', [], (stored) => (isList(stored) ? stored.filter((id): id is string => typeof id === 'string') : undefined));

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
  const page = await link.request('get-notifications', 'unread', null);
  return page.counts.unread;
}

/** The folders of the sessions of projects that are not their project's root: a worktree or an attached folder. */
function otherFolders(data: LiveSessions): string[] {
  const roots = new Map(data.projects.map((project) => [project.id, project.root]));
  return sessionsOf(data).flatMap((session) => {
    const root = roots.get(session.projectId ?? '');
    return root !== undefined && session.projectPath !== root ? [session.projectPath] : [];
  });
}

export interface SideView {
  readonly view: SidebarView;
  /** Folds a project's sessions away, or shows them again. */
  readonly fold: (projectId: string, folded: boolean) => void;
  /** Forgets the places the rows had: they are ordered anew. */
  readonly resort: () => void;
}

export function useSidebarView(data: LiveSessions): SideView {
  const later = useLoaded('side-later', readLater, ['sessions-later-changed']);
  const unread = useLoaded('side-unread', readUnread, ['notifications-changed', 'global-settings-changed']);
  const branches = useBranches(otherFolders(data));
  const [folded, setFolded] = usePreference(FOLDED);
  const [order, setOrder] = useState(() => createOrder());
  const view: SidebarView = { later: new Set(later.data), folded: new Set(folded), unread: unread.data ?? 0, branches, order };
  const fold = (projectId: string, on: boolean): void => {
    const others = folded.filter((id) => id !== projectId);
    setFolded(on ? [...others, projectId] : others);
  };
  return { view, fold, resort: () => setOrder(() => createOrder()) };
}
