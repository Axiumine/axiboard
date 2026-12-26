// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What testing/factory-engine-rig.js hands a test: declarations only. The engine takes fakes of its dependencies,
// which answer what a test says, so their results are not those of the real ones.
import type { FactoryJob, FactorySettings, FactorySource, WorkItem } from '../src/common/factory/types';
import type { FactoryEngine } from '../src/main/factory/engine-types';
import type { JobFiles } from '../src/main/factory/job-files';
import type { FactoryStore } from '../src/main/factory/store';
import type { Fn } from './vm';

export type { Fn, FactoryJob, FactorySettings, FactorySource, WorkItem, FactoryStore };

/** A call a fake was asked: its name, then its arguments. */
export type Call = [string, ...unknown[]];

export type StageName = 'intake' | 'spec' | 'build' | 'review' | 'approve' | 'opinion';

/** The stage runner's calls; `impl` is what answers them. */
export type Stages = Record<StageName, Fn>;

/** The job files the engine keeps, in a map. */
export type MemoryFiles = Omit<JobFiles, 'remove'> & { store: Map<string, string> };

/** What the fakes answer with, for a test to change. */
export interface EngineState {
  repo: string;
  ids: number;
  trusted: unknown[];
  /** The branches a worktree was added for. */
  added: Set<string | undefined>;
  comments: unknown[];
  gate: Fn;
  quota: Fn;
  preflight: Fn;
}

export interface EngineDeps {
  [name: string]: unknown;
  store: FactoryStore;
  files: MemoryFiles;
  sources: Record<string, Fn>;
  stages: Stages & { impl: Stages };
  gitOps: Record<string, Fn>;
  github: Record<string, Fn>;
}

export interface EngineModule {
  createFactoryEngine(deps: EngineDeps): FactoryEngine;
}

export interface Built {
  deps: EngineDeps;
  store: FactoryStore;
  items: Map<string, WorkItem>;
  state: EngineState;
  root: string;
  gitOps: Record<string, Fn>;
  github: Record<string, Fn>;
}

export type Rig = Built & {
  engine: FactoryEngine;
  calls: Call[];
  clock: { t: number };
  P: string;
  FOLDER: string;
  HEAD: string;
  enable(patch?: Partial<FactorySettings>): FactorySettings;
  item(key?: string, extra?: Partial<WorkItem>): WorkItem;
  /** Saves a job in the store, with sensible defaults. */
  job(extra?: Partial<FactoryJob>): FactoryJob;
  get(id: string): FactoryJob | null;
  stage(id: string): FactoryJob['stage'] | undefined;
  names(name: string): Call[];
  notices(): string[];
  logs(): unknown[];
  events(id: string): string[];
  settle(): Promise<void>;
  gate(): { promise: Promise<unknown>; release: (value?: unknown) => void };
  cleanup(): void;
};
