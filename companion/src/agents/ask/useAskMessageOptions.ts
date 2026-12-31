// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of the menu of a message of the Chat: the part of it that is selected, where the app can read it (Axiboard
// Remote), else the whole message, which the Ask screen lets the user cut.

import { currentSelection } from '@/agents/actions/selection';
import { askAbout } from '@/agents/ask/about';
import type { SheetOption } from '@/components/Sheet';
import { useCapability } from '@/store/connection';

export function useAskMessageOptions(sessionId: string | null): (text: string) => SheetOption[] {
  const supported = useCapability('prepare-agent-ask');
  return (text) => {
    if (!supported || !sessionId || !text.trim()) return [];
    // Read while the menu is drawn: choosing in it would lose the selection.
    const selected = currentSelection();
    const selection = selected.trim() ? selected : text;
    return [{ label: 'Ask an agent…', onPress: () => askAbout({ sessionId, selection }) }];
  };
}
