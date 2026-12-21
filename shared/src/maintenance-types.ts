// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The room Axiboard's database takes on the computer, as the app shows it: how
// large the file is, what fills it, and how much of it can be given back.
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

export type { CompactResult, DatabasePart, DatabaseSpace, DatabaseState };
