// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The types of graph-usage.ts, which stays CommonJS (see main-types.d.ts): an
// `export type` there would make esbuild treat it as an ES module.

import type { IpcMainLike } from './ipc/handler-types';

export type GraphState = 'project' | 'loose' | 'gone';

export interface GraphProject {
  id: string;
  name: string;
  root: string;
  folders?: string[];
}

/** One graph as CBM's list_projects gives it, with detail: 'stats'. */
export interface ListedGraph {
  name: string;
  root_path?: string;
  size_bytes?: number;
}

export interface OwnedGraph {
  name: string;
  path: string;
  bytes: number;
  state: GraphState;
  projectId: string | null;
  projectName: string | null;
  /** The project's folder it is of, as the project has it; null when it is only inside one. */
  folder: string | null;
}

export interface GraphError {
  code: string | null;
  message: string;
}

export interface CbmCaller {
  call(tool: string, args: Record<string, unknown>): Promise<unknown>;
}

/** What the deletes and re-indexes use of knowledge.ts. */
export interface KnowledgeService {
  settingsFor(projectId: string): { names: Record<string, string>; indexed: Record<string, true> };
  deleteIndex(projectId: string, folder: string): Promise<unknown>;
  index(projectId: string, folder: string, opts: { wait: boolean }): Promise<{ job?: { state?: string; error?: string | null } | null }>;
}

export interface GraphUsageOptions {
  listProjects: () => GraphProject[];
  client: CbmCaller;
  knowledge: KnowledgeService;
  now?: () => number;
  maxAgeMs?: number;
  log?: { warn?: (...args: unknown[]) => void } | null;
}

export type RemoveResult =
  | { ok: true; deleted: string[]; freedBytes: number; failed: { name: string; error: string }[]; skipped: string[] }
  | { ok: false; error: string };
export type ReindexResult = { ok: true } | { ok: false; error: string };

export interface GraphUsageAnswer {
  ok: true;
  measuring: boolean;
  measuredAt: number | null;
  graphs: OwnedGraph[] | null;
  totalBytes: number | null;
  error: GraphError | null;
}

export interface GraphUsageService {
  get(options?: { force?: boolean }): GraphUsageAnswer;
  remove(state: unknown, names: unknown): Promise<RemoveResult>;
  reindex(name: unknown): Promise<ReindexResult>;
  idle(): Promise<void>;
}

export interface GraphUsageModule {
  registerGraphUsage: (ipcMain: IpcMainLike, options: GraphUsageOptions) => void;
}
