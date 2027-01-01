// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Opened from an Overview widget, the list shows what the widget counted, as the desktop's cards do: no filter hides it,
// and for one next step the list is grouped by next step with the other groups folded. Opened to search ("Search the
// sidebar" of the palette), its search opens and nothing else changes.
import { listPatch } from '@axiboard/shared/overview/list-view';
import { NEXT_STEPS } from '@axiboard/shared/session-next-step';
import { useEffect, useRef } from 'react';
import type { ViewTarget } from '../../ui/contract';
import type { ListChoices } from './list-choices';

interface Chosen {
  readonly choices: ListChoices;
  readonly setChoices: (choices: ListChoices) => void;
  readonly search: { readonly open: () => void };
}

function patched(choices: ListChoices, focusOn: Readonly<Record<string, string>>): ListChoices {
  const step = NEXT_STEPS.find(([key]) => key === focusOn['next'])?.[0];
  const patch = listPatch({ op: 'open-sessions', ...(step ? { step } : {}), ...(focusOn['closed'] ? { withClosed: true } : {}) }, choices.collapsed);
  const view = { ...choices.view, ...(patch.includeClosed ? { includeClosed: true } : {}), filters: patch.filters, group: { by: patch.group.by ?? choices.view.group.by } };
  return { ...choices, agents: [], places: [], byTrack: !patch.group.by && choices.byTrack, collapsed: patch.group.collapsed, view };
}

/** Each asking is followed once: coming back to the list keeps what was chosen since. */
const followed = new WeakSet<object>();

export function useAsked(focusOn: ViewTarget['focusOn'], chosen: Chosen): void {
  const latest = useRef(chosen);
  latest.current = chosen;
  useEffect(() => {
    if (!focusOn || followed.has(focusOn)) return;
    followed.add(focusOn);
    if (focusOn['search']) latest.current.search.open();
    else latest.current.setChoices(patched(latest.current.choices, focusOn));
  }, [focusOn]);
}
