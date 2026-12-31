// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What can be done with an agent from its row and its head (the desktop's More menu, and New session), with the same
// questions. A second tap while a change is on its way does nothing.

import { router, useNavigation } from 'expo-router';
import { useRef } from 'react';
import { Alert } from 'react-native';

import { useAgentSend } from '@/agents/api';
import { openAgentPage, openExport } from '@/agents/routes';
import { dropDraft } from '@/agents/words/drafts';
import type { SheetOption } from '@/components/Sheet';
import type { AgentProfile } from '@axiboard/shared/agent-profile';
import { deleteAgentQuestion, pausedTasksText, whyNotStartable } from '@axiboard/shared/agents-roster-list';

type Agent = Pick<AgentProfile, 'id' | 'name' | 'status' | 'approved'>;

export const startSession = (agentId: string): void => router.push({ pathname: '/new', params: { agent: agentId } });

/** Runs one change at a time. */
export function useOneAtATime() {
  const busy = useRef(false);
  return (run: () => Promise<unknown>): void => {
    if (busy.current) return;
    busy.current = true;
    void run().finally(() => {
      busy.current = false;
    });
  };
}

/** `onDeleted`: what the page of a deleted agent does next. */
export function useAgentCommands(onDeleted?: () => void) {
  const { busy, send } = useAgentSend();
  const once = useOneAtATime();
  const navigation = useNavigation();
  const duplicate = (id: string) =>
    once(async () => {
      const made = await send('duplicate-agent-profile', [id]);
      // Only over the screen it was asked from: the user may have gone on while it was made.
      if (made && navigation.isFocused()) openAgentPage(made.id, 'settings');
    });
  const setArchived = (agent: Agent) => once(() => send('set-agent-profile-status', [agent.id, agent.status === 'archived' ? 'active' : 'archived']));
  const remove = (agent: Agent) => {
    const [title, text] = deleteAgentQuestion(agent.name).split('\n\n');
    const run = () =>
      once(async () => {
        const done = await send('delete-agent-profile', [agent.id]);
        if (!done) return;
        dropDraft(agent.id);
        onDeleted?.();
        const paused = pausedTasksText(done.pausedSchedules);
        if (paused) Alert.alert(paused);
      });
    Alert.alert(title!, text, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: run },
    ]);
  };
  const manage = (agent: Agent): SheetOption[] => [
    { label: 'Duplicate', onPress: () => duplicate(agent.id), disabled: busy },
    { label: 'Export…', onPress: () => openExport(agent.id) },
    { label: agent.status === 'archived' ? 'Unarchive' : 'Archive', onPress: () => setArchived(agent), disabled: busy },
    { label: 'Delete…', destructive: true, onPress: () => remove(agent), disabled: busy },
  ];
  /** The menu of a row: a start and, for one not approved, the way to read it first. */
  const rowMenu = (agent: Agent): SheetOption[] => {
    const why = whyNotStartable(agent);
    return [{ label: 'New session', hint: why || undefined, disabled: !!why, onPress: () => startSession(agent.id) }, ...(agent.approved ? [] : [{ label: 'Approve…', hint: 'read it first', onPress: () => openAgentPage(agent.id, 'overview') }]), ...manage(agent)];
  };
  return { busy, manage, rowMenu };
}
