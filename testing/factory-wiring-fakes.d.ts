// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What testing/factory-wiring-rig.js hands buildFactory and a test: declarations only. Each fake answers what a test
// says, so its results are not those of the real dependency.
import type { FactoryJob, WorkItem } from '../src/common/factory/types';
import type { FactoryStore } from '../src/main/factory/store';
import type { fakeIpc } from './fake-ipc';
import type { Fn } from './vm';

export type { Fn, FactoryJob, WorkItem };

/** A run of the shell, as the factory asks for one. */
export interface ShellSpec {
  [name: string]: unknown;
  binary?: string;
  cli?: string;
  args?: unknown[];
  stdin?: string;
  onStdout?(text: string): void;
}

export interface GitAnswer {
  code: number | null;
  stdout: string;
  stderr: string;
}

/** What a test replaces of the rig. */
export interface Over {
  /** What each run of Claude Code answers, in turn; 'fail' for a run that fails. */
  runs?: unknown[];
  codexRuns?: unknown[];
  opencodeRuns?: unknown[];
  applied?: unknown;
  send?: unknown;
  launch?: unknown;
  cbm?(tool: string, args: unknown): unknown;
  cbmTools?: unknown[];
  cbmBinary?: string;
  graphs?: unknown;
  /** The merge queue the app hands over. */
  queue?: unknown;
  git?(args: string[], cwd: string): unknown;
  gh?(args: string[]): unknown;
  target?: unknown;
  targetFor?(folder: string, remote: string | null): unknown;
  duringRun?(spec: ShellSpec): unknown;
  noClaude?: boolean;
  codex?: string | null;
  opencode?: string | null;
  codexUsage?: unknown;
  codexAuth?: string;
  platform?: string;
  secrets?: unknown;
  keychain?: boolean;
  fetch?(url: string): unknown;
  exists?(file: string): boolean;
  machine?: Fn;
}

/** What the rig saw the factory ask of the world. */
export interface Seen {
  emitted: unknown[][];
  warned: unknown[][];
  /** What was asked of the computer's sleep: the type of a block that started, the id of one that ended. */
  awake: (string | number)[];
  sent: unknown[][];
  launched: ShellSpec[];
  applied: unknown[][];
  shell: ShellSpec[];
  git: [string[], string][];
  gh: string[][];
  usage: number;
  codexUsage: number;
  sinks: unknown[];
  fetched: unknown[][];
  cbm: unknown[][];
  keptSettings: Map<string, unknown>;
}

export interface WiringModule {
  buildFactory(ipcMain: ReturnType<typeof fakeIpc>['ipcMain'], deps: object, io: object): { start: () => void; stop: () => void };
}

export type WiringRig = Seen & {
  seen: Seen;
  dataDir: string;
  db: import('better-sqlite3').Database;
  deps: Record<string, unknown>;
  io: Record<string, unknown>;
  ipc: ReturnType<typeof fakeIpc>;
  factory: ReturnType<WiringModule['buildFactory']>;
  projects: { id: string; name: string }[];
  advance(ms: number): void;
  store: FactoryStore;
};
