// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Data group of a project's settings asks of the main process (src/main/maintenance/ipc.ts).
import type { OldDataDeleted, OldDataPart, ProjectDataState } from '../../../../shared/src/maintenance-types';
import type { MaintenanceApi } from '../../../common/ipc/maintenance-api';
import { errorText } from '../activity/api';

/** The part of window.api that is there: a page of an old test has none of it. */
export const maintenanceApi = (): Partial<MaintenanceApi> | undefined => window.api;

const NOT_HERE = { error: 'The data of a project cannot be read here.' };

/** The answer, or what went wrong as one; a page whose api is a stand-in has none. */
async function asked<T>(call: Promise<T | { error: string } | undefined> | undefined): Promise<T | { error: string }> {
  try {
    return await call ?? NOT_HERE;
  } catch (cause) {
    return { error: errorText(cause) };
  }
}

export const readProjectData = (projectId: string, day?: string): Promise<ProjectDataState | { error: string }> => (
  asked(maintenanceApi()?.getProjectData?.(projectId, ...(day === undefined ? [] : [day]))));

export const deleteOldData = (projectId: string, day: string, parts: readonly OldDataPart[]): Promise<OldDataDeleted | { error: string }> => (
  asked(maintenanceApi()?.deleteOldProjectData?.(projectId, day, parts)));
