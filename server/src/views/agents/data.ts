// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the agent views read and ask. The computer's handlers answer a refusal as { error }: here it is thrown.
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import type { Params, RemoteMethod } from '@axiboard/shared/remote/contract';
import { fieldsOf } from '../../../../src/common/unknown-values';
import type { Link } from '../../link/link';
import type { ComputerMethod, ComputerParams, ComputerResult } from '../../link/computer-methods';
import { accepted } from '../../ui/attempt';
import { useLoaded, type Loaded } from '../../ui/hooks';

type Answer<M extends ComputerMethod> = Exclude<Awaited<ComputerResult<M>>, { error: string }>;

/** Throws the words of a refusal; what passes is an answer. */
function assertAnswer<M extends ComputerMethod>(value: unknown): asserts value is Answer<M> {
  const { error } = fieldsOf(value);
  if (typeof error === 'string' && error) throw new Error(error);
}

export async function ask<M extends ComputerMethod>(link: Link, method: M, ...params: ComputerParams<M>): Promise<Answer<M>> {
  const answer: unknown = await link.computer(method, ...params);
  assertAnswer<M>(answer);
  return answer;
}

/** A method a phone uses too: what it refuses is thrown. */
export const request = async <M extends RemoteMethod>(link: Link, method: M, ...params: Params<M>) => accepted(await link.request(method, ...params));

export const CHANGES = ['agent-profiles-changed'] as const;

/** Every agent, active and archived, in the user's order; none where the engine has no agents. */
export function useAgents(): Loaded<AgentProfileRow[]> {
  return useLoaded('agents', async (link) => (link.has('get-agents') ? await ask(link, 'get-agent-profiles') : []), [...CHANGES, 'projects-changed']);
}
