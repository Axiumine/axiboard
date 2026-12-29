// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The filter of the lists of actions by who did them.
import { agentChoices } from '@axiboard/shared/activity-text';
import type { ActivityAgentCount } from '@axiboard/shared/activity-types';
import type { Dialogs, KeyBinding } from '../../ui/contract';

/** The key that picks an agent: there only when a subagent did something in what the list is about. */
export function agentKey(dialogs: Dialogs, { agents, value, set }: { agents: readonly ActivityAgentCount[]; value: string; set: (agent: string) => void }): KeyBinding[] {
  const choices = agentChoices(agents, value);
  if (!choices.length) return [];
  const run = (): void => {
    void dialogs.pick({ title: 'Whose actions?', choices: choices.map(({ id, label }) => ({ id, title: label })), initial: value }).then((picked) => {
      if (picked !== null) set(picked);
    });
  };
  return [{ key: 'a', label: 'agent', run }];
}
