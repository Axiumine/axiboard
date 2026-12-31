// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the JSON-RPC handler of session-control-mcp.ts is given and answers.

import type { MentionAgent } from '../../shared/src/agent-mentions';
import type { SessionControl } from './session-control';
import type { Asker } from './merge-queue/session-bridge';

/** A JSON-RPC message as far as it is read here: anything may come in. */
export type RpcMessage = Record<string, unknown>;

export interface RpcError {
  code: number;
  message: string;
}

/** Who makes a call (control.checkCaller): its current id, or the reason for the agent. */
export type Caller = { ok: true; callerId: string } | { ok: false; error: string };

export interface RpcContext {
  resolveCaller: () => Caller | Promise<Caller>;
  signal: AbortSignal;
  /** The folder of a connection that serves a whole folder (OpenCode's). */
  folder?: string;
}

/** What runs the tools: the sessions' core, with what it says to some callers only (merge-queue/session-bridge.ts), or that of the apps outside Axiboard (external/). */
export type RpcControl = Pick<SessionControl, 'call' | 'tools'> & {
  toolsFor?: (asker: Asker) => Promise<unknown[]>;
  /** What is said after INSTRUCTIONS. */
  instructionsFor?: (asker: Asker) => Promise<string>;
  /** What is said in place of INSTRUCTIONS, which are for a session. */
  instructions?: (asker: Asker) => string;
  /** The agents who asks may call, which the server gives as resources (session-control-resources.ts). */
  mentionsFor?: (asker: Asker) => Promise<MentionAgent[]>;
  /** Whether who calls may have an image: only a session does, never an app outside Axiboard. */
  givesImages?: boolean;
};

export type RpcAnswer = { jsonrpc: '2.0'; id: unknown; result?: unknown; error?: RpcError };

export interface Logger {
  error: (...args: unknown[]) => void;
}
