// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who the agent of a page is: its mark in its colour, its name and what it does now, what it runs on and its account.
import type { AgentProfile, AgentProfileRow } from '@axiboard/shared/agent-profile';
import { agentStateOf } from '@axiboard/shared/agents-roster-list';
import type { ReactNode } from 'react';
import { Message, plainText, useTheme } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { sessionsOf } from '../../ui/sidebar-model';
import { agentColorOf } from './agent-color';
import { runsWith } from './model';
import { useLogin } from './reads';

/** Whether one of its sessions works now, and is not only open. */
function useBusyAgent(id: string): boolean {
  const store = useLiveSessions();
  return sessionsOf(store).some(({ agentId, sessionId }) => agentId === id && store.live[sessionId]?.busy === true);
}

export function PageHeader({ agent, row }: Readonly<{ agent: AgentProfile; row: AgentProfileRow | undefined }>): ReactNode {
  const theme = useTheme();
  const busy = useBusyAgent(agent.id);
  const login = useLogin(agent.cli, agent.claudeConfigDir);
  const words = [agent.name, agentStateOf(agent, row, busy).text, runsWith(agent), login].filter(Boolean).join(' · ');
  return (
    <box flexDirection="column" flexShrink={0}>
      <box flexDirection="row" paddingLeft={1} paddingRight={1} flexShrink={0}>
        <text flexShrink={0} fg={agentColorOf(theme, agent.color)}>
          {'◆ '}
        </text>
        <box flexGrow={1} flexShrink={1} flexBasis={0}>
          <text fg={theme.accent}>{plainText(words)}</text>
        </box>
      </box>
      {agent.approved ? null : <Message text="Not approved yet: it does not start. Read its instructions and settings, then press y." tone="warning" />}
    </box>
  );
}
