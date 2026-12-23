// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { sessionCounts } from '@axiboard/shared/status-counts';

/**
 * "13/406 sessions · 23 folders · 14 projects", as the desktop's status bar counts them, and what the first two numbers are, for
 * the tooltip. `folders` hold every session, the archived ones too.
 */
export function countsLine({ running, folders, projects }: {
  running: number;
  folders: readonly { sessions: readonly { archived?: unknown }[] }[];
  projects: readonly { status: string }[];
}): { text: string; title: string } {
  const sessions = sessionCounts(running, folders.flatMap((folder) => folder.sessions));
  const active = projects.filter((project) => project.status === 'active').length;
  const text = [
    sessions.text,
    `${folders.length} folder${folders.length === 1 ? '' : 's'}`,
    active ? `${active} project${active === 1 ? '' : 's'}` : '',
  ].filter(Boolean).join(' · ');
  return { text, title: sessions.title };
}
