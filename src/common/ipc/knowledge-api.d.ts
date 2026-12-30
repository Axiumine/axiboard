// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What main answers the Node Knowledge calls of window.api (types.d.ts), as far as the tab reads it.

/** A folder of the project as the project keeps it, or as the status lists it. */
export interface KnFolderRow {
  path: string;
  mode?: string | undefined;
  sourcePath?: string;
  branch?: string;
  [key: string]: unknown;
}

/** One graph's index, as CBM's index_status lists it. */
export interface KnIndexInfo {
  indexed_at?: string;
  nodes?: number;
  cross_repo?: { status?: string; [key: string]: unknown };
  [key: string]: unknown;
}

/** A graph CBM made of a subfolder of a folder that has its own. */
export interface KnInnerGraph {
  rel: string;
  name: string;
}

/** A folder's job: shared/src/knowledge-model's IndexJob, not imported so main and preload do not compile that module. */
export interface KnIndexJob {
  state: string;
  mode?: string;
  kind?: 'index' | 'refresh';
  startedAt?: number;
  finishedAt?: number | null;
  error?: string | null;
}

/** A folder as the status lists it. */
export interface KnFolderStatus extends KnFolderRow {
  name?: string;
  indexed?: boolean;
  index?: KnIndexInfo;
  job?: KnIndexJob | null;
  error?: unknown;
  shared?: boolean;
  inner?: KnInnerGraph[];
}

export interface KnBinaryFound {
  path: string;
  version: string;
  source?: string;
  ok?: boolean;
}

export interface KnDownload {
  step?: string;
  error?: string | null;
}

export interface KnBinary {
  found?: KnBinaryFound | null;
  latest?: string;
  download?: KnDownload | null;
  minimum?: string;
  pinned?: string;
  canDownload?: boolean;
  installDir?: string;
  releasePage?: string;
  updateAvailable?: boolean;
  [key: string]: unknown;
}

/** A Cypher query the project keeps (the Query view). */
export interface KnSavedQuery {
  name: string;
  query: string;
}

export interface KnSettings {
  enabled?: boolean;
  autoRefresh?: boolean;
  crossRepo?: boolean;
  mode?: string;
  toolProfile?: string;
  savedQueries?: KnSavedQuery[];
  [key: string]: unknown;
}

/** The answer of get-knowledge-status. */
export interface KnStatus {
  binary?: KnBinary;
  client?: { running?: boolean; error?: string; halted?: boolean; [key: string]: unknown };
  settings?: KnSettings | undefined;
  folders?: KnFolderStatus[];
  agents?: Record<string, string | undefined>;
  error?: string;
  [key: string]: unknown;
}

/** Any answer of a preload call: { error } when it failed. */
export interface KnResult {
  error?: string;
  canceled?: boolean;
  settings?: KnSettings;
  [key: string]: unknown;
}

/** Where the Lens is served, or why it is not. */
export interface KnLensInfo extends KnResult {
  enabled?: boolean;
  reachable?: boolean;
  port?: number | string;
  project?: string;
  url: string;
}

/** What an import of runtime traces recorded. */
export interface KnTraceImport extends KnResult {
  sent: number;
  skipped: number;
  label: string;
}
