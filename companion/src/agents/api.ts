// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the screens of the agents read and write on the computer (the desktop's remote-agents*.ts): one hook to read, two
// to write. A computer without a method is asked nothing.

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert } from 'react-native';

import type { RequestOptions } from '@/remote/client';
import { queryClient } from '@/remote/query';
import { request, useCapability, useConnection } from '@/store/connection';
import type { Params, Result } from '@axiboard/shared/remote/contract';
import type { AgentMethods } from '@axiboard/shared/remote/contract-agents';
import { AGENT_KEYS } from './events';

export type AgentMethod = keyof AgentMethods;
/** What a method answers when it does not refuse. */
export type AgentAnswer<M extends AgentMethod> = Exclude<Result<M>, { error: string }>;

/** A write may start a CLI or work in a repository: longer than a read takes. */
const WRITE_TIMEOUT_MS = 120_000;

/** Where the answer of a read is kept: `['agent', method, ...params]`. */
export const agentKey = (method: AgentMethod, params: readonly unknown[] = []): unknown[] => ['agent', method, ...params];

/** Everything read of the agents is read again, in the background: only what is on screen is asked. */
export function readAgentsAgain(): void {
  for (const queryKey of AGENT_KEYS) void queryClient.invalidateQueries({ queryKey: [...queryKey] });
}

const isRefusal = (answer: unknown): answer is { error: string } => !!answer && typeof answer === 'object' && typeof (answer as { error?: unknown }).error === 'string';

/** Asks the computer; its refusal is thrown in its own words. */
export async function askAgents<M extends AgentMethod>(method: M, params: Params<M>, options?: RequestOptions): Promise<AgentAnswer<M>> {
  const answer: unknown = await request(method, params, options);
  if (isRefusal(answer)) throw new Error(answer.error);
  return answer as AgentAnswer<M>;
}

/**
 * One read. `params` null: nothing is asked yet. `supported` false: the computer has no such method, or is not connected
 * (`online`). `error` holds its refusal or why the call failed.
 */
export function useAgentRead<M extends AgentMethod>(method: M, params: Params<M> | null, options: { refetchInterval?: number; timeoutMs?: number } = {}) {
  const supported = useCapability(method);
  const online = useConnection((s) => s.status.state === 'online');
  const query = useQuery({
    // A read not asked yet keeps a key of its own: sharing the one of `[]`, its empty parameters could be the ones sent.
    queryKey: params ? agentKey(method, params) : [...agentKey(method), 'not asked'],
    queryFn: () => askAgents(method, params!, options.timeoutMs ? { timeoutMs: options.timeoutMs } : undefined),
    enabled: supported && online && !!params,
    refetchInterval: options.refetchInterval,
  });
  return { data: query.data, loading: query.isLoading, error: query.error, supported, online, reload: query.refetch };
}

/**
 * Writes, for a form or a sheet that says the refusal itself: `error` holds the last one until the next request goes out.
 * `run` answers what the computer answered, or null when it refused. `busy` is true while one is on its way.
 */
export function useAgentRequest() {
  const [pending, setPending] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const run = async <M extends AgentMethod>(method: M, params: Params<M>, options: RequestOptions = { timeoutMs: WRITE_TIMEOUT_MS }): Promise<AgentAnswer<M> | null> => {
    setPending((n) => n + 1);
    setError(null);
    try {
      return await askAgents(method, params, options);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setPending((n) => n - 1);
      readAgentsAgain();
    }
  };
  return { busy: pending > 0, error, run, clear: () => setError(null) };
}

/** Writes, for a button or a menu row: a refusal is told in an alert. */
export function useAgentSend() {
  const [pending, setPending] = useState(0);
  const send = async <M extends AgentMethod>(method: M, params: Params<M>, options: RequestOptions = { timeoutMs: WRITE_TIMEOUT_MS }): Promise<AgentAnswer<M> | null> => {
    setPending((n) => n + 1);
    try {
      return await askAgents(method, params, options);
    } catch (err) {
      Alert.alert('That did not work', err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setPending((n) => n - 1);
      readAgentsAgain();
    }
  };
  return { busy: pending > 0, send };
}
