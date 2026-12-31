// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { openDuel } from '@/agents/routes';
import type { SheetOption } from '@/components/Sheet';
import { useCapability } from '@/store/connection';

/** The computer's limit on the name of a try. */
const TITLE_MAX = 120;

/** The rows of the menu of a phase, an item or a todo that give it to two agents; none for a computer without them. */
export function useDuelOptions(projectId: string): (title: string, prompt: string) => SheetOption[] {
  const can = useCapability('start-agent-duel');
  return (title, prompt) => (can ? [{ label: 'Try with two agents…', onPress: () => openDuel(projectId, { title: title.slice(0, TITLE_MAX), prompt }) }] : []);
}
