// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The desktop's "From a session…" and "Tidy up" beside a memory and the skills: they open Learn, where the engine has it.
import type { KeyBinding } from '../../ui/contract';
import { useShell } from '../../ui/hooks';

export interface LearnWay {
  readonly key: string;
  readonly label: string;
  /** What Learn is opened for. */
  readonly focusOn: Readonly<Record<string, string>>;
}

export function useLearnKeys(ways: readonly LearnWay[]): KeyBinding[] {
  const { link, navigation } = useShell();
  if (!link.has('prepare-agent-learn')) return [];
  return ways.map(({ key, label, focusOn }) => ({ key, label, run: () => navigation.open('agents.learn', { focusOn }) }));
}
