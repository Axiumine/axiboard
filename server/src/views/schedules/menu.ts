// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Scheduled tasks" and "New scheduled task…" in the menu of a project or of a folder.
import type { Link } from '../../link/link';
import type { Navigation } from '../../ui/contract';

interface Menu {
  readonly link: Link;
  readonly navigation: Navigation;
}

interface Place {
  /** The folder; a project's own for a project. */
  readonly path: string;
  readonly projectId?: string | undefined;
}

export function scheduleMenuItems({ link, navigation }: Menu, { path, projectId }: Place): { id: string; title: string; run: () => void }[] {
  if (!link.has('list-schedules')) return [];
  const shown = (): void => (projectId ? navigation.open('schedules.project', { projectId, folder: path }) : navigation.open('schedules.all', {}));
  const made = (): void => (projectId ? navigation.open('schedules.edit-project', { projectId }) : navigation.open('schedules.edit', { focusOn: { cwd: path } }));
  return [
    { id: 'schedules', title: 'Scheduled tasks', run: shown },
    { id: 'new-schedule', title: 'New scheduled task…', run: made },
  ];
}
