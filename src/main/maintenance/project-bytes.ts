// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// About how much room a project takes in the database: its share of each part, by how many of its rows are the project's.
// It reads where every page of the database is, which takes a while: the widget has the indexing worker do it (jobs.ts).
import type Database from 'better-sqlite3';
import type { DatabasePart } from '../../../shared/src/maintenance-types';
import { present } from '../../common/present';
import { countBefore } from '../activity/forget';
import { spaceOf } from './compact';

type Counted = { mine: number; total: number };

/** A project, with the sessions that are its own. */
export interface ProjectRows {
  projectId: string;
  sessionIds: readonly string[];
}

export function bytesOf(database: Database.Database, { projectId, sessionIds }: ProjectRows): number {
  const bytes = new Map(spaceOf(database).parts.map((part) => [part.part, part.bytes]));
  const share = (part: DatabasePart, table: string, own: { where: string; value: string }): number => {
    const { mine, total } = present(database.prepare<[string], Counted>(`SELECT COALESCE(SUM(${own.where}), 0) AS mine, COUNT(*) AS total FROM ${table}`).get(own.value), 'count of the rows');
    return total === 0 ? 0 : (present(bytes.get(part), 'size of the rows') * mine) / total;
  };
  const ofProject = { where: 'projectId = ?', value: projectId };
  return Math.round(share('activity', 'activity_actions', { where: 'sessionId IN (SELECT value FROM json_each(?))', value: JSON.stringify(sessionIds) }) + share('factory', 'factory_jobs', ofProject) + share('plans', 'plan_entries', ofProject));
}

/** The room a project takes, and how much its sessions did before a time. */
export interface MeasuredProject {
  bytes: number;
  actions: number;
  sessions: number;
}

export function measureProject(database: Database.Database, { before, ...rows }: ProjectRows & { before: string }): MeasuredProject {
  const { actions, sessions } = countBefore(database, { ...rows, before });
  return { bytes: bytesOf(database, rows), actions, sessions };
}
