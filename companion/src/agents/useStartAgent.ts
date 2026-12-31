// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agent of a start from the plan or a todo: the one picked in the sheet, else the default of each place.

import { useState } from 'react';
import { Alert } from 'react-native';

import type { RemoteAgent } from '@axiboard/shared/remote/dto-agents';
import { request, useCapability } from '@/store/connection';
import { defaultAgentOf } from './model';
import { useAgentDefaults, useAgents } from './queries';

/** `start` is what the sheet is open on (null when closed): another one starts again from the defaults. */
export function useStartAgent(projectId: string, start: object | null) {
  const { agents, supported, read, loading: agentsLoading, error } = useAgents();
  const { defaults, loading, error: defaultsError } = useAgentDefaults(start ? projectId : undefined);
  const [picked, setPicked] = useState<{ for: object | null; id: string | null }>({ for: null, id: null });
  const chosen = start && picked.for === start ? picked.id : undefined;
  const agentOf = (trackId: string | null): RemoteAgent | null => {
    const id = chosen === undefined ? defaultAgentOf(defaults, trackId ?? undefined) : chosen;
    return agents.find((agent) => agent.id === id) ?? null;
  };
  /** A default that could not be looked up (a list read before stands when reading it again fails): only a pick of the user's starts without it. */
  const failed = supported && start && chosen === undefined ? (((read ? null : error) ?? defaultsError)?.message ?? null) : null;
  return {
    agents: supported ? agents : [],
    /** What the field shows as picked. */
    shown: agentOf(null),
    choose: (id: string | null) => setPicked({ for: start, id }),
    agentOf,
    failed,
    /** The agents or the defaults are not read: a start waits, so it does not go without the one meant. */
    waiting: (supported && (loading || agentsLoading)) || !!failed,
  };
}

/** The check before a start from the sheet: false when it cannot start, or the user does not go on after a warning. */
export function useMayStartAgent() {
  const canCheck = useCapability('check-agent-start');
  return async (agent: RemoteAgent, projectId: string, projectPath: string): Promise<boolean> => {
    if (!canCheck) return true;
    const check = await request('check-agent-start', [{ profileId: agent.id, projectId, projectPath, cli: null, readOnly: false }]);
    if ('error' in check) throw new Error(check.error);
    const text = check.problems.map((problem) => problem.text).join('\n');
    if (!check.ok) throw new Error(text || 'This agent cannot start here.');
    if (!check.problems.length) return true;
    return new Promise((resolve) => {
      Alert.alert(
        'Start anyway?',
        text,
        [
          { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
          { text: 'Start', onPress: () => resolve(true) },
        ],
        { cancelable: true, onDismiss: () => resolve(false) },
      );
    });
  };
}
