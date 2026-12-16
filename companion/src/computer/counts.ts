// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/** "2 running · 3 sessions · 2 folders · 1 project", as the desktop's status bar counts them. */
export function countsLine({ running, folders, projects }: {
  running: number;
  folders: readonly { sessions: readonly unknown[] }[];
  projects: readonly { status: string }[];
}): string {
  const sessions = folders.reduce((n, folder) => n + folder.sessions.length, 0);
  const active = projects.filter((project) => project.status === 'active').length;
  return [
    running ? `${running} running` : '',
    `${sessions} sessions`,
    `${folders.length} folders`,
    active ? `${active} project${active === 1 ? '' : 's'}` : '',
  ].filter(Boolean).join(' · ');
}
