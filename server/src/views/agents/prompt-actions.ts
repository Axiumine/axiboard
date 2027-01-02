// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions of an agent that can write a prompt in a form, as the desktop's chips: one that works on selected text is
// not there, as nothing is selected in a form.
import { useLoaded } from '../../ui/hooks';
import { ask, CHANGES } from './data';

/** `key` names the form that reads them; none are read with no agent. */
export function usePromptActions(key: string, agentId: string) {
  return useLoaded(key, async (link) => (agentId ? (await ask(link, 'get-agent-actions', agentId)).filter((action) => !action.prompt.includes('{{selection}}')) : []), CHANGES);
}
