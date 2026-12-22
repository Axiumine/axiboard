// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ActivityMemory, ActivityOverview, ActivityPage, ActivitySearch, ActivitySettings, ActivityUse, HistoryRequest } from '../../../shared/src/activity-types';

/** What the Activity tab and the project's settings ask of the main process (src/main/activity/ipc.ts). */
export interface ActivityApi {
  /** Everything the tab shows of a project, since a time or from the start. */
  getActivity(projectId: string, options?: { since?: string }): Promise<ActivityOverview | { error: string }>;
  searchActivity(projectId: string, search: ActivitySearch): Promise<ActivityPage | { error: string }>;
  getActivitySettings(projectId: string): Promise<ActivitySettings | { error: string }>;
  /** Turning the index off deletes what it holds of the project; turning it on reads the transcripts again. */
  saveActivitySetting(projectId: string, use: ActivityUse, on: boolean): Promise<ActivitySettings | { error: string }>;
  /** Starts the session that reviews the harness; the answer comes once it runs. */
  reviewActivity(projectId: string): Promise<{ sessionId: string } | { error: string }>;
  /** What can be restored of the project's memory.md; refused while its memory updates are off, like the two below. */
  getActivityMemory(projectId: string): Promise<ActivityMemory | { error: string }>;
  /** Keeps a copy of memory.md and starts the session that updates it. */
  startMemoryUpdate(projectId: string): Promise<{ sessionId: string } | { error: string }>;
  /** Puts a copy back; `hash` is of the file the user was asked about. `saved` names the copy of what it held. */
  restoreMemory(projectId: string, name: string, hash: string): Promise<{ saved: string | null } | { error: string }>;
  /** Asks where to save the history of a project, and writes it. */
  downloadHistory(projectId: string, request: HistoryRequest): Promise<{ saved: string } | { canceled: true } | { error: string }>;
  /** More of the past was read, or a setting changed; null for every project. */
  onActivityChanged(callback: (projectId: string | null) => void): () => void;
}
