// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the parts of the process monitor (process-monitor.ts) share: what one monitor holds, and what it answers.

import type { ExecFileOptions } from 'child_process';
import type { TreeProcess, TreeSummary } from './process-monitor-tree';

export type Exec = (file: string, args: string[], options?: ExecFileOptions) => Promise<string>;

/** An owner measured: its own fields plus its tree's summary and processes. */
export type MeasuredOwner<O extends { pid?: number | null }> = O & TreeSummary & { processes: TreeProcess[]; found: boolean };

export interface Usage<O extends { pid?: number | null }> {
  owners: MeasuredOwner<O>[];
  app: TreeSummary;
  total: { rssBytes: number; processCount: number };
  measure: 'working-set' | 'footprint' | 'rss';
}

export type KillResult = { ok: true } | { ok: false; error: string };
export type StopResult = { ok: true; terminated: number; killed: number } | { ok: false; error: string };

/** The state of one monitor, with what it uses of the computer. */
export interface MonitorContext {
  platform: string;
  exec: Exec;
  kill: (pid: number, signal: string) => void;
  sleep: (ms: number) => Promise<unknown>;
  now: () => number;
  readFile: (file: string) => Promise<string>;
  totalmem: () => number;
  freemem: () => number;
  /** For the programs it runs: numbers printed the C way, whatever the user's locale. */
  env: NodeJS.ProcessEnv;
  /** pid → footprints read lately, so a refresh every few seconds (and two viewers at once) does not read them all every time. */
  footprintCache: Map<number, { bytes: number; name: string; at: number }>;
  footprintMissing: boolean;
}
