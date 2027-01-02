// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';

import type { LocalModelDto, LocalModelsDto, LocalModelTry } from '@axiboard/shared/remote/dto-local-model';
import { queryClient } from '@/remote/query';
import { sizeText } from '@/settings/speech';
import { request, useCapability, useConnection } from '@/store/connection';

// The models that Ollama has on the computer (remote-local-model.ts), to pick
// from in Voice › Model for commands and in CLIs › Who does the work, and
// those it can download. They are read again when a setting of the voice
// changes and when a download starts or ends, and while one goes on.

const KEY = ['local-model'];
const WHILE_COMING_MS = 2000;
/** The first try reads the model into the memory of the computer. */
const TRY_MS = 180_000;

export function useLocalModels(isShown = true) {
  const online = useConnection((s) => s.status.state === 'online');
  const isKnown = useCapability('get-local-model');
  return useQuery({
    queryKey: KEY,
    queryFn: () => request('get-local-model'),
    enabled: online && isKnown && isShown,
    refetchInterval: ({ state }) => (state.data?.download ? WHILE_COMING_MS : false),
  });
}

const wordsOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** Starts a download, or stops the one under way without a name; gives back why it was not done, or null. */
export async function bringModel(name: string | null): Promise<string | null> {
  try {
    const { error } = await (name === null ? request('cancel-local-model-download') : request('download-local-model', [name]));
    return error;
  } catch (err) {
    return wordsOf(err);
  } finally {
    void queryClient.invalidateQueries({ queryKey: KEY });
  }
}

/** Gives the chosen model a command, in which nothing is done; what came of it, in words. */
export async function tryModel(): Promise<{ ok: boolean; text: string }> {
  try {
    const done: LocalModelTry = await request('try-local-model', [], { timeoutMs: TRY_MS });
    return done.ok ? { ok: true, text: `It understood “${done.said}” in ${Number((done.ms / 1000).toFixed(1))} s. Nothing was done.` } : { ok: false, text: done.error };
  } catch (err) {
    return { ok: false, text: wordsOf(err) };
  }
}

/** How large a model is, or how far its download is. */
export function modelSize({ name, bytes, isInstalled }: LocalModelDto, download: LocalModelsDto['download']): string {
  if (download?.name === name) return download.total > 0 ? `${sizeText(download.done)} of ${sizeText(download.total)}` : 'Starting…';
  return isInstalled ? `${sizeText(bytes)} on the computer’s disk` : `About ${sizeText(bytes)} to download`;
}

/** What can be picked: the models the computer has, and none of them. */
export function modelNames(state: LocalModelsDto | undefined): { key: string; label: string }[] {
  if (!state?.models.length) return [];
  return [{ key: '', label: 'None' }, ...state.models.map(({ name }) => ({ key: name, label: name }))];
}

/** Why what the user asks in their own words is not understood now. */
export function modelProblem(state: LocalModelsDto | undefined): string | null {
  if (!state) return null;
  // The computer's own words, which are of itself: also why it does not ask an Ollama that is elsewhere.
  if (state.problem) return `The computer says: ${state.problem}`;
  return state.isRunning ? null : 'Ollama does not answer on the computer. Dictation and the commands said word by word work without it.';
}
