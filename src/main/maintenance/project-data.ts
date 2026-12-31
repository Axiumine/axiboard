// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the database and the data folder hold of a project beside its own rows
// (db.ts deletes those): the activity of its sessions, the copies of the
// conversations that others continued, the jobs of its software factory,
// what was accepted of its agent setup, what its agent profiles know of it, what sessions changed in it, what its
// Overview keeps and which apps outside Axiboard may see it. They go with the
// project. The transcripts of its sessions are the CLIs', and stay.
import type Database from 'better-sqlite3';
import { giveUpProject, handoffSources } from '../activity/forget';
import { createOwnership, type OwnershipDb } from '../activity/ownership';
import type { ActivityQueries } from '../activity/queries';
import { forgetAgentSetup } from '../agent-setup/store';
import { forgetAgentProject } from '../agents/schema';
import { forgetClientProjects } from '../external/client-store';
import type { JobFiles } from '../factory/job-files';
import type { FactoryStore } from '../factory/store';
import type { HandoffFiles } from '../handoff/files';
import { forgetChanges } from '../manage/change-log';
import { forgetOverview } from '../overview/forget';
import type { BeforeDelete } from '../project-hooks';

export interface ProjectDataDeps {
  database: Database.Database;
  db: OwnershipDb & { getAllCached(): { sessionId: string; projectPath?: string | null }[] };
  queries: Pick<ActivityQueries, 'sessions'>;
  factory: Pick<FactoryStore, 'listJobs' | 'forgetProject'>;
  files: Pick<JobFiles, 'remove'>;
  handoffs: Pick<HandoffFiles, 'remove'>;
}

/** The jobs that are over. A stopped one is not: it can be resumed, and keeps its worktree. */
const OVER: ReadonlySet<string> = new Set(['merged', 'rejected']);
export const isOver = ({ stage }: { stage: string }): boolean => OVER.has(stage);
const NAMED = 3;

export class ProjectData {
  readonly #deps: ProjectDataDeps;
  /** The conversations with a copy, of each project that is being deleted: the files go once it is. */
  readonly #copied = new Map<string, string[]>();

  constructor(deps: ProjectDataDeps) {
    this.#deps = deps;
  }

  /** Keeps a project whose factory has work that is not over: its worktrees would be left with nobody to finish or remove them. */
  beforeDelete({ id, name }: { id: string; name: string }): BeforeDelete {
    const { database, factory } = this.#deps;
    const open = factory.listJobs(id).filter((job) => !isOver(job));
    if (open.length > 0) {
      const names = open
        .slice(0, NAMED)
        .map(({ id: job }) => job)
        .join(', ');
      const more = open.length > NAMED ? ` and ${open.length - NAMED} more` : '';
      return { error: `${name} was not removed: its software factory has jobs that are not over (${names}${more}). Let them finish, or reject them, then remove the project.` };
    }
    // Asked for now: once the project is gone, nothing says whose they were.
    const sessionIds = this.sessionsOf(id);
    this.#copied.set(id, [...sessionIds, ...handoffSources(database, id)]);
    return {
      clean: () => {
        giveUpProject(database, id, sessionIds);
        factory.forgetProject(id);
        forgetAgentSetup(database, id);
        forgetAgentProject(database, id);
        forgetChanges(database, id, sessionIds);
        forgetOverview(database, id, sessionIds);
        forgetClientProjects(database, id);
      },
    };
  }

  /** Once the project is deleted: the files of its jobs, and the copies of its conversations. */
  afterDelete(projectId: string): void {
    this.#deps.files.remove(projectId);
    this.#deps.handoffs.remove(this.#copied.get(projectId) ?? []);
    this.#copied.delete(projectId);
  }

  /** The sessions of a project: those with some activity, whatever is left of their transcripts, and those in the lists. */
  sessionsOf(projectId: string): string[] {
    const { db, queries } = this.#deps;
    const ownerOf = createOwnership(db);
    const all = [...queries.sessions(), ...db.getAllCached()];
    return [...new Set(all.filter(({ sessionId, projectPath }) => ownerOf(sessionId, projectPath) === projectId).map(({ sessionId }) => sessionId))];
  }
}
