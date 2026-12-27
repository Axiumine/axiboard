// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the settings ask about the database: the room it takes, and compacting it;
// and of a project, what it has in it and deleting its past. Every argument comes
// from a page and is checked here.
import type { OldDataPart } from '../../../shared/src/maintenance-types';
import { OLD_PARTS } from '../../../shared/src/old-data';
import { isList } from '../../common/unknown-values';
import type { IpcMainLike, Wrappers } from '../ipc/handler-types';
import type { OldProjectData } from './old-data';
import type { DatabaseMaintenance } from './service';

export interface MaintenanceIpcDeps {
  maintenance: DatabaseMaintenance;
  oldData: OldProjectData;
  isProject: (projectId: string) => boolean;
  /** Tells the pages that the room the database takes changed. */
  changed: () => void;
}

const NO_PROJECT = { error: 'There is no such project.' };
const NO_PARTS = { error: 'Choose at least one thing to delete.' };
const PARTS = new Set<unknown>(OLD_PARTS);

/** The day a page names; one that is not a text is no day, and is refused as such. */
function dayIn(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  return typeof value === 'string' ? value : '';
}

export function registerMaintenance(ipcMain: IpcMainLike, { guarded }: Pick<Wrappers, 'guarded'>, { maintenance, oldData, isProject, changed }: MaintenanceIpcDeps): void {
  const isKnown = (projectId: unknown): projectId is string => typeof projectId === 'string' && isProject(projectId);
  ipcMain.handle(
    'get-database-space',
    guarded(() => maintenance.state()),
  );
  ipcMain.handle(
    'compact-database',
    guarded(() => maintenance.compactNow()),
  );
  ipcMain.handle(
    'get-project-data',
    guarded((projectId: unknown, day: unknown) => (isKnown(projectId) ? oldData.state(projectId, dayIn(day)) : NO_PROJECT)),
  );
  // For the widget of the Overview; `before` is a moment, not a day.
  ipcMain.handle(
    'measure-project-data',
    guarded((projectId: unknown, before: unknown) => (isKnown(projectId) ? oldData.measure(projectId, String(before)) : NO_PROJECT)),
  );
  ipcMain.handle(
    'delete-old-project-data',
    guarded(async (projectId: unknown, day: unknown, asked: unknown) => {
      if (!isKnown(projectId)) return NO_PROJECT;
      const parts = isList(asked) ? asked.filter((part): part is OldDataPart => PARTS.has(part)) : [];
      if (parts.length === 0) return NO_PARTS;
      const answer = await oldData.remove(projectId, dayIn(day) ?? '', parts);
      changed();
      return answer;
    }),
  );
}
