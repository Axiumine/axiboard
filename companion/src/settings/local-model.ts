// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';

import type { LocalModelsDto } from '@axiboard/shared/remote/dto-local-model';
import { request, useCapability, useConnection } from '@/store/connection';

// The models that Ollama has on the computer (remote-local-model.ts), to pick
// from in Voice › Model for commands and in CLIs & sessions › Who does the work. They
// are read again when a setting of the voice changes; a download is started on
// the computer.

export function useLocalModels(isShown = true) {
  const online = useConnection((s) => s.status.state === 'online');
  const isKnown = useCapability('get-local-model');
  return useQuery({ queryKey: ['local-model'], queryFn: () => request('get-local-model'), enabled: online && isKnown && isShown });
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
