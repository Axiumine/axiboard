// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Tables view of a project's Workboard reads and asks (src/main/workboard/tables/ipc.ts). What an agent changed is
// taken back with revertWorkboardChange, as for a board.
import type { PageRequest, TableChangeAnswer, TableHistory, TableList, TablePage, TablesChanged } from '../../../shared/src/workboard/data/answers';
import type { TableDef } from '../../../shared/src/workboard/data/model';
import type { TableOp } from '../../../shared/src/workboard/data/ops';

interface Failed {
  error: string;
}

export type ManageTablesRequest =
  | { do: 'create'; name?: string; def?: TableDef; records?: { id: string; values: Readonly<Record<string, unknown>> }[] }
  /** A table file that Axiboard wrote (export as JSON). */
  | { do: 'import'; text: string }
  | { do: 'duplicate' | 'remove' | 'restore'; tableId: string }
  | { do: 'export'; tableId: string; format: 'csv' | 'json' };
export type ManageTablesAnswer = { id: string; file?: { name: string; text: string } } | Failed;

export interface WorkboardTablesApi {
  getWorkboardTables(projectId: string): Promise<TableList | Failed>;
  manageWorkboardTables(projectId: string, request: ManageTablesRequest): Promise<ManageTablesAnswer>;
  getWorkboardTable(projectId: string, tableId: string, page?: PageRequest): Promise<TablePage | Failed>;
  changeWorkboardTable(projectId: string, tableId: string, ops: readonly TableOp[]): Promise<TableChangeAnswer>;
  getWorkboardTableHistory(projectId: string, tableId: string): Promise<TableHistory | Failed>;
  onWorkboardTablesChanged(callback: (change: TablesChanged) => void): () => void;
}
