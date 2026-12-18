// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { FactoryLevel, FactorySettings, FactorySource, FactoryState, HumanAction, WorkItem } from '../factory/types';

/** What the Factory tab asks of the engine (src/main/factory/ipc.ts). */
export type FactoryActionRequest =
  | { op: 'enqueue'; keys: string[]; level?: FactoryLevel }
  | { op: 'job'; jobId: string; action: HumanAction }
  | { op: 'pause'; on: boolean }
  | { op: 'stop-all' }
  | { op: 'mark'; key: string; on: boolean }
  | { op: 'consent'; what: 'enable' | 'autopilot' | 'merge' | 'unprotected'; typed?: string }
  | { op: 'open-session'; jobId: string };

export type FactoryAnswer = { ok: true; jobs?: string[] } | { error: string };

/** Whether a folder can take factory jobs, and how far they may go. */
export interface FactoryPreflight {
  ok: boolean;
  /** The folder has no GitHub remote: jobs end at a ready branch. */
  local: boolean;
  maxLevel: FactoryLevel | null;
  repo: string | null;
  items: { key: string; ok: boolean; text: string }[];
}

/** The part of window.api for the software factory (types.ts has the rest). */
export interface FactoryApi {
  getFactoryState(projectId: string): Promise<FactoryState | { error: string }>;
  getFactoryWorkItems(projectId: string, source: FactorySource): Promise<WorkItem[] | { error: string }>;
  factoryAction(projectId: string, action: FactoryActionRequest): Promise<FactoryAnswer>;
  saveFactorySettings(projectId: string, patch: Partial<FactorySettings>): Promise<{ ok: true; settings: FactorySettings } | { error: string }>;
  /** The job's file names, and the text of `name` when one is asked for ('' asks only for the names). */
  readFactoryJobFile(projectId: string, jobId: string, name: string): Promise<{ names: string[]; text: string | null } | { error: string }>;
  factoryPreflight(projectId: string, folder: string): Promise<FactoryPreflight | { error: string }>;
  /** A project's factory changed: read its state again. */
  onFactoryChanged(callback: (projectId: string) => void): () => void;
}
