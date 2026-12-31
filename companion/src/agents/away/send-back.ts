// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Send back to <agent>": the failed checks of a session's pull request go to the session that wrote the code. Reading
// the checks takes seconds, and a second press must not send them twice.

import { useQuery } from '@tanstack/react-query';
import { Alert } from 'react-native';
import { create } from 'zustand';

import { askAgents, readAgentsAgain } from '@/agents/api';
import { useSessionPullRequests } from '@/session-extras/pull-requests';
import { request, useCapability, useConnection } from '@/store/connection';
import { AWAY_WORDS, failedPullRequest } from '@axiboard/shared/agents-away-unattended';

const useSending = create<Record<string, true>>(() => ({}));

async function sendBack(sessionId: string, url: string): Promise<void> {
  if (useSending.getState()[sessionId]) return;
  useSending.setState({ [sessionId]: true });
  try {
    await askAgents('send-back-pull-request', [sessionId, url], { timeoutMs: 120_000 });
    Alert.alert(AWAY_WORDS.sent);
  } catch (err) {
    Alert.alert('That did not work', err instanceof Error ? err.message : String(err));
  } finally {
    useSending.setState((all) => Object.fromEntries(Object.entries(all).filter(([id]) => id !== sessionId)) as Record<string, true>, true);
    readAgentsAgain();
  }
}

/** The name of the agent of a session, from the lists the app already reads; asked only when one is needed. */
function useAgentName(sessionId: string, wanted: boolean): string | undefined {
  const online = useConnection((s) => s.status.state === 'online');
  const { data } = useQuery({ queryKey: ['projects'], queryFn: () => request('get-projects', [false]), enabled: online && wanted });
  if (!wanted) return undefined;
  return data?.flatMap((folder) => folder.sessions).find((session) => session.sessionId === sessionId)?.agentName ?? undefined;
}

/** What can be sent back from this session; null for one of no agent, or with no failed pull request. */
export function useSendBack(sessionId: string) {
  const supported = useCapability('send-back-pull-request');
  const pulls = useSessionPullRequests().bySession[sessionId];
  const sending = useSending((all) => !!all[sessionId]);
  const failed = supported && pulls ? failedPullRequest(pulls) : undefined;
  const agentName = useAgentName(sessionId, !!failed);
  if (!failed || !agentName) return null;
  return {
    agentName,
    number: failed.number,
    sending,
    title: `Send back to ${agentName}: the failed checks of #${failed.number} and its comments go to the session that wrote the code`,
    send: () => void sendBack(sessionId, failed.url),
  };
}
