// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The fakes of testing/opencode-tools-rig.js, over the parts of src/main/opencode-tools.ts's options: declarations
// only. The service, the host, the graph and the timers stand in for the real ones, with the members the module calls.
import type { ToolsSession, createOpencodeTools } from '../src/main/opencode-tools';

export type { ToolsSession };
export type Options = Parameters<typeof createOpencodeTools>[0];
export type Tools = ReturnType<typeof createOpencodeTools>;
export type Plan = ReturnType<Tools['plan']>;
export type PlanInput = Parameters<Tools['plan']>[0];

export interface FakeTimer {
  at: number;
  fn: () => void;
}

export interface FakeTimers {
  pending: Set<FakeTimer>;
  now(): number;
  setTimeout(fn: () => void, ms: number): FakeTimer;
  clearTimeout(timer: FakeTimer): void;
  /** Moves the clock, running what is due, in order. */
  advance(ms: number): Promise<void>;
}

export interface Reply {
  status: number;
  body: unknown;
}

export interface Sent {
  directory?: string;
  body?: { value?: unknown } | null;
}

export type Answer = (method: string, apiPath: string, sent: Sent) => Reply | null | undefined;

export interface FakeService {
  stateHome: string;
  discover(): Promise<{ ok: true; id: string; version: string } | { ok: false; reason: string }>;
  supportsClientMcp(): Promise<unknown>;
  request(method: string, apiPath: string, sent?: Sent): Promise<Reply>;
}

export interface HostInput {
  service: unknown;
  callerOf: unknown;
  name: string;
}

export interface FakeHost extends HostInput {
  retain(folder: string): string | null;
  release(folder: string): void;
  ready(folder: string): Promise<unknown>;
  serverName(folder: string): string | null | undefined;
  close(): void;
}

export interface FakeGraph {
  service: unknown;
  calls: unknown[][];
  ensure(folder: string, server: unknown): Promise<string>;
  release(folder: string): void;
  remove(folder: string): Promise<boolean>;
  close(): void;
}

/** A launch the module asked to prepare: `finish` ends it with a result. */
export interface Prepared {
  input: unknown;
  deps: unknown;
  done?: Promise<unknown>;
  finish?: (result: unknown) => void;
}

export interface FakeLog {
  lines: string[];
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
  debug(...args: unknown[]): void;
}

/** What a test reads of the rig, before the tools are made over it. */
export interface RigState {
  dataDir: string;
  record: unknown[][];
  hosts: FakeHost[];
  services: FakeService[];
  graphs: FakeGraph[];
  prepared: Prepared[];
  sessions: Map<string, ToolsSession>;
  texts: Set<string>;
  isReady: Map<string, Promise<unknown>>;
  events: unknown[][];
  log: FakeLog;
  timers: FakeTimers;
  settings: Record<string, unknown>;
  /** The folder of a session by its id, or the error reading it throws. */
  moves: Record<string, string | Error>;
}

export type Rig = RigState & { tools: Tools };

export interface RigOptions {
  env?: Record<string, string>;
  settings?: Record<string, unknown>;
  platform?: string;
  support?: string;
  discovered?: () => boolean;
  version?: string;
  answer?: Answer | null;
  texts?: Set<string>;
  retained?: (folder: string) => string | null;
  serverNameOf?: (folder: string, name: string) => string | null | undefined;
  folders?: Record<string, string | Error>;
  realpath?: (folder: string) => string;
}

/** The module's options with the fakes in place of the real service, host, graph, preparation and timers. */
export type FakeOptions = Omit<Options, 'timers' | 'makeService' | 'makeHost' | 'makeGraph' | 'prepare'> & {
  timers: FakeTimers;
  makeService(input: { stateHome: string }): FakeService;
  makeHost(input: HostInput): FakeHost;
  makeGraph(input: { service: unknown }): FakeGraph;
  prepare(input: unknown, deps: unknown): Promise<unknown>;
};

export interface ToolsModule {
  createOpencodeTools(options: FakeOptions): Tools;
}

export interface LaunchSpec {
  key?: string;
  launchId?: string;
  projectPath?: string;
  isNew?: boolean;
  options?: Exclude<PlanInput['options'], undefined>;
  shell?: string;
  graph?: PlanInput['graph'];
  extra?: Partial<ToolsSession>;
}
