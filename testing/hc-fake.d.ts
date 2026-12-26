// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The fake herdr-core of testing/hc-fake-core.js: declarations only.
import type { PassThrough } from 'node:stream';
import type { Frame, HcEngine, HcPty, ExitInfo, TerminalRecord, createHcEngine } from '../src/main/hc-engine';

export type Engine = HcEngine;
export type EngineOptions = NonNullable<Parameters<typeof createHcEngine>[0]>;
export type { Frame, ExitInfo, TerminalRecord };

/** What a call of the engine carries: each method reads its own part (size: run; terminal: attach, kill). */
export interface HcParams {
  terminal?: string;
  labels?: Record<string, string>;
  size?: { cols: number; rows: number };
}

/** One JSON-RPC call of the engine, as it arrived. */
export interface HcCall {
  id: number;
  method: string;
  params: HcParams;
}

export interface FakeCore {
  calls: HcCall[];
  frames: Frame[];
  terminals: TerminalRecord[];
  toEngine: PassThrough;
  /** Sends stream bytes on a terminal's channel. */
  stream(address: string, bytes: string | Buffer): void;
  end(address: string, reason: unknown): void;
  channelOf(address: string): number | null;
  /** address -> bytes sent right after the attach reply, in the same write */
  firstPaint: Map<string, string | Buffer>;
  connect(): { input: PassThrough; output: PassThrough; kill(): void };
}

export interface CoreOptions {
  generation?: number;
  terminals?: TerminalRecord[];
  firstChannel?: number;
  onCall?: (msg: HcCall, take: { go(): void; fail(kind: string, message: string): void; core: FakeCore }) => unknown;
}

/** What connection n of reconnectingEngine does. */
export type Plan = CoreOptions | 'ends' | 'silent' | 'throws' | undefined;

/** A connection the engine made: a core's, or, for one that threw, only what was kept of it. */
export type Connection = Partial<FakeCore> & Pick<FakeCore, 'calls' | 'frames'> & { killed: boolean; drop?: () => void };

/** A terminal of the engine, with what it sent and how it ended. */
export type OpenPty = HcPty & { out: string[]; exits: ExitInfo[] };

/** What a followed promise came to. */
export interface Outcome {
  value?: unknown;
  error?: unknown;
}
