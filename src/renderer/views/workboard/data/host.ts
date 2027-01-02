// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the table views ask of whoever shows them: the app's tab, or a page on a phone. They never reach for window.api.
import type { PageRequest, TableChangeAnswer, TableHistory, TableList, TablePage, TablesChanged } from '../../../../../shared/src/workboard/data/answers';
import type { TableOp } from '../../../../../shared/src/workboard/data/ops';
import type { ManageTablesAnswer, ManageTablesRequest } from '../../../../common/ipc/workboard-tables-api';

export type Failed = { error: string };

export interface TablesHost {
  list(projectId: string): Promise<TableList | Failed>;
  manage(projectId: string, request: ManageTablesRequest): Promise<ManageTablesAnswer>;
  read(projectId: string, tableId: string, page?: PageRequest): Promise<TablePage | Failed>;
  change(projectId: string, tableId: string, ops: readonly TableOp[]): Promise<TableChangeAnswer>;
  history(projectId: string, tableId: string): Promise<TableHistory | Failed>;
  /** Takes back what an agent changed. */
  revert(projectId: string, changeId: string): Promise<{ ok: boolean; error?: string }>;
  /** Told when a table, or the list of them, changed; returns how to stop. */
  subscribe(listener: (change: TablesChanged) => void): () => void;
  /** Gives the user a file. */
  save(name: string, text: string): void;
  openLink(url: string): void;
  /** Opens the Plan tab, where there is one. */
  openPlan?: () => void;
}
