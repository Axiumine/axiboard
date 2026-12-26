// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The fakes of testing/knowledge-rig.js, over the parts of src/main/knowledge.ts's context: declarations only.
// The module assigns its exports at run time, so it has no type to import: what the rig calls of it is described here.

export interface ProjectRow {
  [key: string]: unknown;
  id: string;
  name: string;
}

export interface FolderRow {
  projectId: string;
  path: string;
  mode: string;
  sortOrder: number;
  sourcePath?: string;
  branch?: string;
}

/** A folder of a test project: a path, or a worktree's row. */
export type FolderSpec = string | (Partial<FolderRow> & { path: string });

export interface FakeDb {
  rows: { projects: ProjectRow[]; folders: FolderRow[]; settings: Map<string, unknown> };
  addProject(id: string, folders: FolderSpec[], extra?: Partial<ProjectRow>): void;
  getSetting(key: string): unknown;
  setSetting(key: string, value: unknown): void;
  deleteSetting?(key: string): void;
  listProjects(): ProjectRow[];
  getProject(id: string): ProjectRow | null;
  listProjectFolders(projectId: string): FolderRow[];
}

/** The program the fake locator found. */
export type Found = { path: string; version: string; ok: boolean; source: string } | null;

/** A CBM tool's answer, as a test gives it. */
export type Handler = (args: Record<string, unknown>) => unknown;

export interface FakeClient {
  calls: { tool: string; args: Record<string, unknown>; options: unknown }[];
  prompts: { name: string; args: Record<string, unknown> }[];
  handlers: Record<string, Handler>;
  setFound(found: Found): void;
  resets: number;
  call(tool: string, args?: Record<string, unknown>, options?: unknown): Promise<unknown>;
  prompt(name: string, args: Record<string, unknown>): Promise<string>;
  refresh(): Found;
  reset(): void;
  status(): unknown;
}

/** What the rig hands the module; a test may add to it. */
export interface RigContext {
  [key: string]: unknown;
  db: FakeDb;
  client: FakeClient;
  emit(channel: string, payload: Record<string, unknown>): void;
}

export interface KnowledgeModule {
  init(ctx: RigContext): void;
  settingsFor(projectId: string): Record<string, unknown>;
}

export interface SetupOptions {
  handlers?: Record<string, Handler>;
  projects?: Record<string, FolderSpec[]>;
  projectExtra?: Record<string, Partial<ProjectRow>>;
  withDelete?: boolean;
  /** Merged into the context; a key set to undefined is left out. */
  over?: Record<string, unknown>;
}
