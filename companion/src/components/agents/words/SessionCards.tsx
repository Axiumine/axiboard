// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions of the Overview: the ones open now, and the last ones that ended.

import { Text } from 'react-native';

import { useAgentRead } from '@/agents/api';
import { AGENT_CLI_LABELS } from '@/agents/model';
import { openSession, useProjectName, useSessionName } from '@/agents/words/reads';
import { InfoRow } from '@/components/project/Section';
import { relativeTime } from '@/sessions/model';
import { useConnection } from '@/store/connection';
import type { AgentSessionRow } from '@axiboard/shared/agent-profile';
import { howStarted } from '@axiboard/shared/agents-words-overview';
import { readWords } from './OverviewCards';
import { Card, words } from './parts';

/** How many of its past sessions Last answers shows. */
const LAST = 5;

function SessionLine({ session }: { session: AgentSessionRow }) {
  const projectName = useProjectName();
  const sessionName = useSessionName();
  const busy = useConnection((s) => !!s.live[session.sessionId]?.busy);
  const open = busy ? 'Working' : 'Open';
  const state = session.running ? (session.attention ? 'Needs input' : open) : '';
  const about = [state, session.cli ? AGENT_CLI_LABELS[session.cli] : '', projectName(session.projectId), howStarted(session, (id) => sessionName(id, 'another session')), session.model, relativeTime(session.startedAt)];
  return <InfoRow title={session.title || 'New session'} meta={about.filter(Boolean).join(' · ')} onPress={() => openSession(session.sessionId)} />;
}

export function SessionCards({ agentId }: { agentId: string }) {
  const read = useAgentRead('get-agent-sessions', [agentId, 0]);
  const rows = read.data?.rows ?? [];
  const working = rows.filter((session) => session.running);
  const past = rows.filter((session) => !session.running).slice(0, LAST);
  const empty = <Text style={words.dim}>{readWords(read, 'Nothing yet.')}</Text>;
  const lines = (sessions: AgentSessionRow[]) => (sessions.length ? sessions.map((session) => <SessionLine key={session.sessionId} session={session} />) : empty);
  return (
    <>
      <Card title="Open now" meta={working.length === 1 ? '1 session' : `${working.length} sessions`}>
        {lines(working)}
      </Card>
      <Card title="Last answers">{lines(past)}</Card>
    </>
  );
}
