// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { CompactResult, DatabaseState } from '../../../shared/src/maintenance-types';

/** What the settings ask of the main process about the database (src/main/maintenance/ipc.ts). */
export interface MaintenanceApi {
  getDatabaseSpace(): Promise<DatabaseState | { error: string }>;
  /** Writes the file again without what is empty; the answer comes when it is done. */
  compactDatabase(): Promise<CompactResult | { error: string }>;
  /** The room it takes changed, or it is being compacted. */
  onDatabaseChanged(callback: () => void): () => void;
}
