// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The computer's database as the phone reads and changes it (remote-maintenance.ts).
import type { CompactResult, DatabaseState, OldDataDeleted, OldDataPart, ProjectDataState } from '@axiboard/shared/maintenance-types';
import type { Link } from '../../link/link';

type Caller = Pick<Link, 'request'>;

export interface OldDataAsked {
  readonly projectId: string;
  /** YYYY-MM-DD: what is from before it goes. */
  readonly day: string;
  readonly parts: readonly OldDataPart[];
}

/** The answer, or the computer's refusal thrown. */
function answered<T extends object>(answer: T | { error: string }): T {
  if ('error' in answer) throw new Error(String(answer.error));
  return answer;
}

export const readSpace = async (link: Caller): Promise<DatabaseState> => answered<DatabaseState>(await link.request('get-database-space'));

/** What the database has of a project, and what of it is from before a day, when one is given. */
export const readProjectData = async (link: Caller, projectId: string, day: string | null = null): Promise<ProjectDataState> => answered<ProjectDataState>(await link.request('get-project-data', projectId, day));

export const compact = async (link: Caller): Promise<CompactResult> => answered<CompactResult>(await link.request('compact-database'));

export const deleteParts = async (link: Caller, { projectId, day, parts }: OldDataAsked): Promise<OldDataDeleted> => answered<OldDataDeleted>(await link.request('delete-old-project-data', projectId, day, [...parts]));
