// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The past of a project, up to a day the user chooses: how much there is in the
// database, and deleting it. Only when the user asks, and never the last days.
// What goes on now is left alone: the open jobs of the factory, with the ones
// they build on, and the active phases and todos of the plan. The sessions stay
// in the lists as long as their transcripts are there.
import type Database from 'better-sqlite3';
import type { DatabasePart, OldData, OldDataDeleted, OldDataPart, ProjectDataState } from '../../../shared/src/maintenance-types';
import { newestDay } from '../../../shared/src/old-data';
import type { FactoryJob } from '../../common/factory/types';
import { present } from '../../common/present';
import { countBefore, keepSince } from '../activity/forget';
import type { JobFiles } from '../factory/job-files';
import type { FactoryStore } from '../factory/store';
import { isWorthCompacting, sizeOf, spaceOf } from './compact';
import type { MaintenanceDeps } from './service';
import { countOldPlan, deleteOldPlan } from './old-plan';
import { isOver, type ProjectData } from './project-data';

export interface OldDataDeps extends Pick<MaintenanceDeps, 'indexer'> {
  database: Database.Database;
  data: Pick<ProjectData, 'sessionsOf'>;
  factory: Pick<FactoryStore, 'listJobs' | 'deleteJobs'>;
  files: Pick<JobFiles, 'remove'>;
  /** Tells the pages that something of the project changed. */
  changed: (part: OldDataPart, projectId: string) => void;
  now: () => Date;
}

type Wrong = { error: string };
type Counted = { mine: number; total: number };

const NOTHING: OldData = { actions: 0, sessions: 0, reviews: 0, jobs: 0, phases: 0, todos: 0 };
const NOT_A_DAY: Wrong = { error: 'Choose a day, such as 2026-01-31.' };
const TOO_NEW: Wrong = { error: 'Choose a day at least a week ago: what is newer is not deleted.' };

export class OldProjectData {
  readonly #deps: OldDataDeps;

  constructor(deps: OldDataDeps) {
    this.#deps = deps;
  }

  /** The room a project takes, and what it has from before a day, when one is given. */
  state(projectId: string, day?: string): ProjectDataState | Wrong {
    const start = day === undefined ? null : this.#startOf(day);
    if (start !== null && 'error' in start) return start;
    return { bytes: this.#bytesOf(projectId), old: start && this.#oldOf(projectId, start.before) };
  }

  /** Deletes what a project has from before a day, of the parts named. */
  async remove(projectId: string, day: string, parts: readonly OldDataPart[]): Promise<OldDataDeleted | Wrong> {
    const { database, changed } = this.#deps;
    const start = this.#startOf(day);
    if ('error' in start) return start;
    const { before } = start;
    const old = this.#oldOf(projectId, before);
    const deleted = { ...NOTHING };
    // The plan and the factory first: the activity may have to wait for the sessions to be indexed.
    if (parts.includes('plan')) {
      deleteOldPlan(database, { projectId, before });
      Object.assign(deleted, { phases: old.phases, todos: old.todos });
      changed('plan', projectId);
    }
    if (parts.includes('factory')) {
      deleted.jobs = this.#deleteJobs(projectId, before);
      changed('factory', projectId);
    }
    if (parts.includes('activity')) {
      const failed = await this.#deleteActivity(projectId, before);
      changed('activity', projectId);
      if (failed) return failed;
      Object.assign(deleted, { actions: old.actions, sessions: old.sessions, reviews: old.reviews });
    }
    return { deleted, canCompact: isWorthCompacting(sizeOf(database)) };
  }

  /** The first moment of a day where the user is, or why it cannot be chosen. */
  #startOf(day: string): { before: string } | Wrong {
    const start = new Date(`${day}T00:00:00`);
    if (!/^\d{4}-\d\d-\d\d$/.test(day) || Number.isNaN(start.getTime())) return NOT_A_DAY;
    return day > newestDay(this.#deps.now()) ? TOO_NEW : { before: start.toISOString() };
  }

  #oldOf(projectId: string, before: string): OldData {
    const { database, data } = this.#deps;
    return {
      ...countBefore(database, { projectId, sessionIds: data.sessionsOf(projectId), before }),
      ...countOldPlan(database, { projectId, before }),
      jobs: this.#oldJobs(projectId, before).length,
    };
  }

  /** The jobs that were over before a time, but those an open job builds on. */
  #oldJobs(projectId: string, before: string): FactoryJob[] {
    const jobs = this.#deps.factory.listJobs(projectId);
    const parents = new Set(jobs.filter(job => !isOver(job)).map(({ parentJobId }) => parentJobId));
    return jobs.filter(job => isOver(job) && job.updatedAt < before && !parents.has(job.id));
  }

  #deleteJobs(projectId: string, before: string): number {
    const { factory, files } = this.#deps;
    const jobs = this.#oldJobs(projectId, before);
    factory.deleteJobs(projectId, jobs);
    for (const { id } of jobs) files.remove(projectId, id);
    return jobs.length;
  }

  async #deleteActivity(projectId: string, before: string): Promise<Wrong | null> {
    const { database, data, indexer } = this.#deps;
    // First of all what is read from now on: the worker may be reading an old transcript.
    keepSince(database, projectId, before);
    const result = await indexer.maintain({ kind: 'forget-before', sessionIds: data.sessionsOf(projectId), before });
    return 'error' in result ? result : null;
  }

  /** The project's share of each part, by how many of its rows are the project's. */
  #bytesOf(projectId: string): number {
    const { database, data } = this.#deps;
    const bytes = new Map(spaceOf(database).parts.map(part => [part.part, part.bytes]));
    const share = (part: DatabasePart, table: string, own: { where: string; value: string }): number => {
      const { mine, total } = present(database.prepare<[string], Counted>(`SELECT COALESCE(SUM(${own.where}), 0) AS mine, COUNT(*) AS total FROM ${table}`).get(own.value), 'count of the rows');
      return total === 0 ? 0 : present(bytes.get(part), 'size of the rows') * mine / total;
    };
    const ofProject = { where: 'projectId = ?', value: projectId };
    return Math.round(share('activity', 'activity_actions', { where: 'sessionId IN (SELECT value FROM json_each(?))', value: JSON.stringify(data.sessionsOf(projectId)) })
      + share('factory', 'factory_jobs', ofProject) + share('plans', 'plan_entries', ofProject));
  }
}
