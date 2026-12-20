// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert } from 'react-native';

import { act } from '@/projects/queries';
import { queryClient } from '@/remote/query';
import { useCapability, useConnection } from '@/store/connection';
import type {
  FactoryActionAnswer, FactoryAskAnswerDto, FactoryModelsDto, FactoryPreflightDto, FactoryRemoteAction, FactorySaveAnswer, FactorySettingsPatchDto, FactoryStateDto,
} from '@axiboard/shared/remote/dto-factory';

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

/** Whether the computer offers the whole Factory tab: its settings, its work and its checks (a desktop older than that has the reduced tab). */
export function useFactoryFull(): boolean {
  return useCapability('get-factory-work-items');
}

/**
 * The state of a project's factory, read again. Not waited for: it can take a minute to give up (20 seconds a try, and a retry) when the
 * connection has gone quiet, and a button that waits for it is dead all that time, while the answer it waits for is already in.
 */
function readAgain(projectId: string): void {
  void queryClient.invalidateQueries({ queryKey: ['factory', projectId] });
}

/** An action on the factory, then its state read again (in the background); the computer's refusal is thrown. */
export async function factoryAction(projectId: string, action: FactoryRemoteAction): Promise<FactoryActionAnswer> {
  try {
    return await act<FactoryActionAnswer>('factory-action', [projectId, action]);
  } finally {
    readAgain(projectId);
  }
}

/** An action on the factory, answered as the computer answered it: a refusal or a call that failed is `{ error }` with the computer's own words. */
export async function settle(projectId: string, action: FactoryRemoteAction): Promise<FactoryActionAnswer> {
  try {
    return await factoryAction(projectId, action);
  } catch (err: any) {
    return { error: err.message };
  }
}

/** The settings of the form, saved; the computer fits the numbers to its limits and answers with the settings it kept. Its refusal is thrown. */
export async function saveFactorySettings(projectId: string, patch: FactorySettingsPatchDto): Promise<FactorySaveAnswer> {
  try {
    return await act<FactorySaveAnswer>('save-factory-settings', [projectId, patch]);
  } finally {
    readAgain(projectId);
  }
}

/** What a folder of the project needs for jobs, as the computer checks it. */
export function factoryPreflight(projectId: string, folder: string): Promise<FactoryPreflightDto> {
  return act<FactoryPreflightDto>('factory-preflight', [projectId, folder], { timeoutMs: 60_000 });
}

/** OpenRouter's models, from the computer's copy or, with `refresh`, read again. */
export function factoryModels(refresh: boolean): Promise<FactoryModelsDto> {
  return act<FactoryModelsDto>('factory-models', ['openrouter', { refresh }], { timeoutMs: 60_000 });
}

/** A question in plain words; the answer may propose one action, which runs only when the user confirms it. */
export function askFactory(projectId: string, text: string): Promise<FactoryAskAnswerDto> {
  return act<FactoryAskAnswerDto>('ask-factory', [projectId, text], { timeoutMs: 120_000 });
}

/**
 * Runs `work` with the buttons' busy flag up, and puts it down however `work` ends (it answers, it is refused, it throws): a flag
 * that stayed up would leave Pause, Resume and every other button of the tab dead until the app was restarted.
 */
export async function whileBusy<T>(setBusy: (busy: boolean) => void, work: () => Promise<T>): Promise<T> {
  setBusy(true);
  try {
    return await work();
  } finally {
    setBusy(false);
  }
}

/**
 * What a button of the Factory tab does to the factory: the action is sent, the state is read again, and the computer's refusal is
 * told in an alert. `busy` is true while one is on its way, so the buttons wait. `send` answers what the computer answered, or null
 * when it refused.
 */
export function useFactorySend(projectId: string): { busy: boolean; send: (action: FactoryRemoteAction) => Promise<FactoryActionAnswer | null> } {
  const [busy, setBusy] = useState(false);
  const send = async (action: FactoryRemoteAction): Promise<FactoryActionAnswer | null> => {
    const answer = await whileBusy(setBusy, () => settle(projectId, action));
    if ('error' in answer) {
      Alert.alert('That did not work', answer.error);
      return null;
    }
    return answer;
  };
  return { busy, send };
}

/**
 * The same, for a sheet that tells the refusal itself, in the words of the computer, under its buttons: `error` holds the last
 * refusal until the next request goes out.
 */
export function useFactoryRequest(projectId: string): { busy: boolean; error: string | null; run: (action: FactoryRemoteAction) => Promise<FactoryActionAnswer | null>; clear: () => void } {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (action: FactoryRemoteAction): Promise<FactoryActionAnswer | null> => {
    setError(null);
    const answer = await whileBusy(setBusy, () => settle(projectId, action));
    if ('error' in answer) {
      setError(answer.error);
      return null;
    }
    return answer;
  };
  return { busy, error, run, clear: () => setError(null) };
}
