// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The room Axiboard's database takes on the computer, as the app shows it: how
// large the file is, what fills it, and how much of it can be given back; and
// what a project has in it from before a day, which the user may delete.
//
// Shared with the phone app (@axiboard/shared): types only.

/** What fills the database, by what it is for. */
type DatabasePart = 'search' | 'sessions' | 'activity' | 'plans' | 'factory' | 'other';

interface DatabaseSpace {
  /** The size of the file. */
  bytes: number;
  /** The part of it that holds nothing: what was deleted, kept for new data until the file is compacted. */
  freeBytes: number;
  /** What fills the rest, the largest first. */
  parts: { part: DatabasePart; bytes: number }[];
}

interface DatabaseState extends DatabaseSpace {
  /** It is being compacted now. */
  compacting: boolean;
}

/** The size of the file before and after. */
interface CompactResult {
  before: number;
  after: number;
}

/** What can be deleted of a project's past: each is asked for apart. */
type OldDataPart = 'activity' | 'factory' | 'plan';

/** What there is in a project from before a day. */
interface OldData {
  /** The actions of its agents, and in how many sessions; the tokens of those days go with them. */
  actions: number;
  sessions: number;
  /** The reviews of the harness. */
  reviews: number;
  /** The jobs of the software factory that were merged or rejected before then. */
  jobs: number;
  /** What went into the archive of the plan before then: the phases, with their items, and the todos. */
  phases: number;
  todos: number;
}

interface ProjectDataState {
  /** About how much of the database is of the project; the texts of its sessions are not counted. */
  bytes: number;
  /** What there is from before the day asked for; null when none was. */
  old: OldData | null;
}

interface OldDataDeleted {
  deleted: OldData;
  /** Enough of the file is empty now to compact it. */
  canCompact: boolean;
}

export type { CompactResult, DatabasePart, DatabaseSpace, DatabaseState, OldData, OldDataDeleted, OldDataPart, ProjectDataState };
