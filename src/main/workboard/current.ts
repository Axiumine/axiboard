// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The app's Workboard, for what is made before it is (the sessions' tools, and the undo of what they changed).
import type { NewChange } from '../manage/change-log';
import type { WorkboardService } from './service';
import type { TableService } from './tables/service';

/** What sessions changed in Axiboard (manage/change-log.ts), as far as a board is concerned. */
export interface BoardLog {
  record(change: NewChange): void;
  /** A change of a board was taken back there. */
  reverted(changeId: string): void;
}

/** `service` comes from app/workboard-wiring.ts, `log` from app/agent-tools-wiring.ts. */
export const workboard: { service: WorkboardService | null; tables: TableService | null; log: BoardLog | null } = { service: null, tables: null, log: null };
