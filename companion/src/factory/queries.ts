// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';

import { act } from '@/projects/queries';
import { queryClient } from '@/remote/query';
import { useCapability, useConnection } from '@/store/connection';
import type { FactoryActionAnswer, FactoryAskAnswerDto, FactoryRemoteAction, FactoryStateDto } from '@axiboard/shared/remote/dto-factory';

// A project's software factory, on the computer (remote-factory.ts): its state, what the user does to it, and Ask the factory.

/** Whether the computer has the Factory tab (a desktop older than it does not). */
export function useFactorySupported(): boolean {
  return useCapability('get-factory-state');
}

/** Whether the computer can answer Ask the factory (its handler may come later than the state). */
export function useAskSupported(): boolean {
  return useCapability('ask-factory');
}

/** The state of a project's factory, read again when the computer says it changed (factory-changed, store/connection). */
export function useFactoryState(projectId: string | undefined, enabled = true) {
  const online = useConnection((s) => s.status.state === 'online');
  const supported = useFactorySupported();
  return useQuery({
    queryKey: ['factory', projectId],
    queryFn: () => act<FactoryStateDto>('get-factory-state', [projectId]),
    enabled: online && supported && enabled && !!projectId,
  });
}

/** An action on the factory, then its state read again; the computer's refusal is thrown. */
export async function factoryAction(projectId: string, action: FactoryRemoteAction): Promise<FactoryActionAnswer> {
  try {
    return await act<FactoryActionAnswer>('factory-action', [projectId, action]);
  } finally {
    await queryClient.invalidateQueries({ queryKey: ['factory', projectId] });
  }
}

/** A question in plain words; the answer may propose one action, which runs only when the user confirms it. */
export function askFactory(projectId: string, text: string): Promise<FactoryAskAnswerDto> {
  return act<FactoryAskAnswerDto>('ask-factory', [projectId, text], { timeoutMs: 120_000 });
}
