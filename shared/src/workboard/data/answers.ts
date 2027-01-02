// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// answers.ts — what the computer answers about the tables of a project: to its windows, and later to paired devices.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { Author } from '../types';
import type { TableDef, TableRecord } from './model';
import type { TableOp } from './ops';

/** A table or a source in the list at the left. A source that is read when it is opened has no count. */
interface TableSummary {
  id: string;
  name: string;
  count: number | null;
  readOnly: boolean;
}
interface TableList {
  tables: TableSummary[];
  sources: TableSummary[];
  /** The tables that were deleted and can still be had back. */
  removed: { id: string; name: string; deletedAt: string }[];
}
/** A page of a table: its records from `offset`, or those that changed after `since` with the ids of those gone. */
interface TablePage {
  id: string;
  def: TableDef;
  rev: number;
  records: TableRecord[];
  total: number;
  gone: string[];
  readOnly: boolean;
  /** Why a source has nothing to show, when it could not be read. */
  notice?: string | undefined;
}
interface PageRequest {
  offset?: number;
  limit?: number;
  since?: number;
}
/** `undo`: the changes that take these back. `stale`: what somebody else changed meanwhile, left as it is. */
type TableChangeAnswer = { ok: true; rev: number; undo: TableOp[]; stale: string[]; changeId?: string } | { ok: false; error: string; stale?: string[] };

interface DeletedRecord {
  record: TableRecord;
  deletedAt: string;
}
interface AgentTableChange {
  id: string;
  by: Author;
  at: string;
  summary: string;
  isReverted: boolean;
}
interface TableHistory {
  deleted: DeletedRecord[];
  changes: AgentTableChange[];
}
/** The event `workboard-tables-changed`. With no table, the list of them changed; with no project, a source of every one. */
interface TablesChanged {
  projectId: string | null;
  tableId: string | null;
}

export type { AgentTableChange, DeletedRecord, PageRequest, TableChangeAnswer, TableHistory, TableList, TablePage, TableSummary, TablesChanged };
