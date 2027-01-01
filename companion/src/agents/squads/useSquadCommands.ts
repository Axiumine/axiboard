// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is done with a squad of agents from its row, as the desktop's menu (squad-actions.ts), with the same questions.
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { Alert } from 'react-native';

import { askAgents, useAgentSend } from '@/agents/api';
import { FILE_TIMEOUT } from '@/agents/squads/files';
import { useOneAtATime } from '@/agents/roster/useAgentCommands';
import type { SheetOption } from '@/components/Sheet';
import type { SquadRow } from '@axiboard/shared/agent-squads';
import { deleteSquadQuestion, restoreSquadQuestion, type AgentsQuestion } from '@axiboard/shared/agents-squads-text';

/** Runs it after a yes. */
export function askFirst({ title, text, yes }: AgentsQuestion, run: () => void): void {
  Alert.alert(title, text, [
    { text: 'Cancel', style: 'cancel' },
    { text: yes, style: 'destructive', onPress: run },
  ]);
}

const said = (err: unknown): string => (err instanceof Error ? err.message : String(err));

async function copyJson(id: string): Promise<void> {
  try {
    await Clipboard.setStringAsync((await askAgents('get-agents-file', ['squads', id], FILE_TIMEOUT)).text);
  } catch (err) {
    Alert.alert('Not copied', said(err));
  }
}

/** The editor of a squad; of a new one without an id. */
export const openSquad = (id?: string): void => router.push({ pathname: '/agents/squad', params: id ? { id } : {} });

export const startSquad = (squad: string, projectId: string): void => router.push({ pathname: '/new-squad', params: { projectId, squad } });

export function useSquadCommands() {
  const { busy, send } = useAgentSend();
  const once = useOneAtATime();
  const squadMenu = (squad: SquadRow): SheetOption[] => [
    { label: 'Edit…', onPress: () => openSquad(squad.id) },
    { label: 'Duplicate', disabled: busy, onPress: () => once(() => send('duplicate-agent-squad', [squad.id])) },
    { label: 'Copy JSON', onPress: () => void copyJson(squad.id) },
    ...(squad.origin === 'changed' ? [{ label: 'Restore…', disabled: busy, onPress: () => askFirst(restoreSquadQuestion(squad), () => once(() => send('restore-agent-squad', [squad.id]))) }] : []),
    { label: 'Delete…', destructive: true, disabled: busy, onPress: () => askFirst(deleteSquadQuestion(squad), () => once(() => send('delete-agent-squad', [squad.id]))) },
  ];
  return { squadMenu };
}
