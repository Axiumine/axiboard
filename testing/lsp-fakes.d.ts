// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The fakes of testing/lsp-manager-rig.js: declarations only. The manager keeps its timers and its processes without
// looking into them, so the test's own stand in for Node's.
import type { EventEmitter } from 'node:events';
import type { PassThrough } from 'node:stream';
import type { LspManagerOptions, createLspManager } from '../src/main/lsp/manager';
import type { LocatedServer } from '../src/main/lsp/session';

export type { LocatedServer };

export interface FakeChild extends EventEmitter {
  stdin: PassThrough;
  stdout: PassThrough;
  stderr: PassThrough;
  /** What the manager wrote, each message parsed. */
  received: unknown[];
  reply(message: unknown): boolean;
  /** The signals it was sent. */
  killed: (string | number)[];
  kill(signal?: string | number): boolean;
  /** How the manager started it. */
  file?: string;
  args?: string[];
  opts?: unknown;
}

export interface FakeTimer {
  fn: () => void;
  ms: number;
  cleared: boolean;
}

/** The manager's options, with the test's processes and timers in place of Node's. */
export type FakeManagerOptions = Omit<LspManagerOptions, 'spawn' | 'setTimer' | 'clearTimer'> & {
  spawn(file: string, args: string[], options: unknown): FakeChild;
  setTimer(fn: () => void, ms: number): FakeTimer;
  clearTimer(timer: FakeTimer): void;
};

export interface LspModule {
  createLspManager(options: FakeManagerOptions): ReturnType<typeof createLspManager>;
}

export type ManagerOverrides = Partial<FakeManagerOptions> & { enabled?: boolean; located?: LocatedServer | null };
