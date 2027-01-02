// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A Link with no engine: the answers are given, the calls are kept, events are sent by the test. The parameters of each
// call of a phone method are checked with the engine's own rules (engine-rules.ts): one it would refuse fails the test.
import type { RemoteMethod } from '@axiboard/shared/remote/contract';
import type { ComputerMethod } from '../../src/link/computer-methods';
import type { GitRunning, Link, LinkEvent } from '../../src/link/link';
import { refusedByEngine } from './engine-rules';

/** By method: the answer, or a function of the parameters that gives it (it may throw, or give a promise). */
export type Answers = Partial<Record<RemoteMethod, unknown>>;

export interface Call {
  readonly method: string;
  readonly params: readonly unknown[];
}

export interface FakeLinkOptions {
  readonly computer?: Partial<Record<ComputerMethod, unknown>>;
  /** Methods this engine says it has not. */
  readonly missing?: readonly RemoteMethod[];
  /** What runs on repositories, as the program tells it; without it the link keeps none. */
  readonly running?: () => readonly GitRunning[];
}

export interface FakeLink extends Link {
  readonly calls: Call[];
  /** The parameters of every call of a method, oldest first. */
  readonly callsOf: (method: RemoteMethod | ComputerMethod) => (readonly unknown[])[];
  readonly emit: (event: LinkEvent['event'], ...args: unknown[]) => void;
  /** Changes or adds an answer, for what comes after. */
  readonly answer: (method: RemoteMethod | ComputerMethod, value: unknown) => void;
  /** How many listen to events now. */
  readonly listeners: () => number;
}

/** A computer with no agents: what every view that offers them reads, unless the test says otherwise. Nothing waits on it,
 * and no project of it asks a review before landing. */
const NO_AGENTS = {
  'get-agent-profiles': [],
  'get-agent-defaults': { project: null, tracks: {} },
  'get-agent-actions': [],
  'get-unattended-state': { waits: [], night: [] },
  'get-agent-usage': { tokens: 0, costUsd: null, isPartial: false, sessions: 0, weeklyTokens: 0 },
  'check-agent-landing': { ok: true },
  // No unsaved text kept, and a store that takes it.
  'draft-get': null,
  'draft-set': { ok: true },
  'draft-remove': true,
  'list-drafts': [],
  'get-chosen-remotes': [],
  // No CLI was added.
  'get-other-clis': [],
  // No CLI was let think about the tasks.
  'get-voice-thinkers': [],
  // Nothing waits unsent in a prompt: a message has its turn.
  'claim-prompt': { waiting: null },
};

const isAnswer = (value: unknown): value is (...given: readonly unknown[]) => unknown => typeof value === 'function';

/**
 * A call the engine would refuse: the view hears it as it would, and the test fails whatever the view does with the
 * error, by an exception nothing catches.
 */
function refusalOf(method: string, params: readonly unknown[]): Error | null {
  const refused = refusedByEngine(method, params);
  if (refused === null) return null;
  const error = new Error(`The engine refuses this call: ${refused}. ${method}(${JSON.stringify(params).slice(1, -1)})`);
  setImmediate(() => {
    throw error;
  });
  return error;
}

export function createFakeLink(answers: Answers = {}, options: FakeLinkOptions = {}): FakeLink {
  const known = new Map<string, unknown>(Object.entries({ ...NO_AGENTS, ...answers, ...options.computer }));
  const listeners = new Set<(event: LinkEvent) => void>();
  const calls: Call[] = [];
  async function answerOf(method: string, params: readonly unknown[]): Promise<unknown> {
    calls.push({ method, params });
    if (!known.has(method)) throw new Error(`No answer for ${method}`);
    const answer = known.get(method);
    return isAnswer(answer) ? await answer(...params) : answer;
  }
  // An answer is what the test says it is: the overload gives it the type the caller expects.
  function call(method: string, params: readonly unknown[]): Promise<never>;
  function call(method: string, params: readonly unknown[]): Promise<unknown> {
    return answerOf(method, params);
  }
  const { running } = options;
  return {
    calls,
    ...(running ? { gitRunning: () => Promise.resolve(running()) } : {}),
    request: (method, ...params) => {
      const refused = refusalOf(method, params);
      return refused ? Promise.reject(refused) : call(method, params);
    },
    computer: (method, ...params) => call(method, params),
    onEvent: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    has: (method) => !options.missing?.includes(method),
    callsOf: (method) => calls.filter((one) => one.method === method).map((one) => one.params),
    emit: (event, ...args) => {
      for (const listener of [...listeners]) listener({ event, args });
    },
    answer: (method, value) => known.set(method, value),
    listeners: () => listeners.size,
  };
}
