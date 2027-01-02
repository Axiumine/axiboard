// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { projectSnoozed } from '@axiboard/shared/snooze';
import type { Project } from './model';

export type ProjectMenuAction = 'new-session' | 'rename' | 'new-track' | 'new-squad' | 'note' | 'tasks' | 'attach-folder' | 'star' | 'wake' | 'snooze' | 'done' | 'settings' | 'remove' | 'stop-all' | 'export-plan' | 'remove-icon' | 'edit-overview';
export type ProjectMenuEntry = { action: ProjectMenuAction; label: string; destructive?: boolean };

/**
 * A project's actions, in the order of its menu: the sheet the ⋯ of the
 * project page opens, and a long press on the project in the Projects list.
 * A snoozed project wakes, or snoozes again; a done one has neither.
 * `canEditOverview` says whether the computer saves an Overview composed here.
 */
export function projectMenu(project: Pick<Project, 'status' | 'snoozedUntil' | 'starred'>, now: number, canEditOverview = false): ProjectMenuEntry[] {
  const done = project.status === 'done';
  const entries: ProjectMenuEntry[] = [
    { action: 'new-session', label: 'New session…' },
    { action: 'rename', label: 'Rename…' },
    { action: 'new-track', label: 'New track…' },
    { action: 'new-squad', label: 'New squad…' },
    { action: 'note', label: 'Note' },
    { action: 'tasks', label: 'Tasks…' },
    { action: 'export-plan', label: 'Export plan…' },
    { action: 'attach-folder', label: 'Attach a folder…' },
    ...(canEditOverview ? [{ action: 'edit-overview', label: 'Edit overview' } as const] : []),
    { action: 'star', label: project.starred ? 'Unstar' : 'Star' },
  ];
  if (!done && projectSnoozed(project, now)) entries.push({ action: 'wake', label: 'Wake now' }, { action: 'snooze', label: 'Snooze again…' });
  else if (!done) entries.push({ action: 'snooze', label: 'Snooze…' });
  entries.push({ action: 'remove-icon', label: 'Remove icon' }, { action: 'stop-all', label: 'Stop all sessions' }, { action: 'done', label: done ? 'Reopen' : 'Mark as done' }, { action: 'settings', label: 'Settings' }, { action: 'remove', label: 'Remove project…', destructive: true });
  return entries;
}
