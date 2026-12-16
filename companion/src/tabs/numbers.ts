// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { unreadText } from '@axiboard/shared/notifications-model';
import type { SidebarCounts } from '@axiboard/shared/remote/dto-files';

/** What the numbers of the tabs are made from; undefined for what is not known (yet, or by an older desktop). */
export type TabFacts = {
  projects?: readonly { status: string }[];
  running?: number;
  counts?: SidebarCounts;
  accounts?: number;
  /** The share of the computer's memory Axiboard uses, as it is written ('19%'). */
  memory?: string;
  /** The unread notifications; null when the computer's settings hide their number. */
  unread?: number | null;
  version?: string | null;
};

/**
 * The number in the icon of each tab, by the tab's name, as the desktop's
 * sidebar has them: the active projects, the running sessions, the plans, the
 * opened files, the Claude accounts, the memory Axiboard uses, the unread
 * notifications and the version.
 * A tab with nothing known has none.
 */
export function tabNumbers({ projects, running, counts, accounts, memory, unread, version }: TabFacts): Readonly<Record<string, string | undefined>> {
  return {
    projects: projects && String(projects.filter((project) => project.status === 'active').length),
    index: running === undefined ? undefined : String(running),
    plans: counts && String(counts.plans),
    opened: counts && String(counts.openedFiles.length),
    stats: accounts ? String(accounts) : undefined,
    processes: memory || undefined,
    notifications: unread ? unreadText(unread) : undefined,
    settings: version || undefined,
  };
}
