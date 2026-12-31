// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Overview tab of an agent: what waits for the user, what it runs on, and its sessions of now and before.

import { ScrollView, Text } from 'react-native';

import { AGENT_CLI_LABELS } from '@/agents/model';
import type { AgentTabProps } from '@/agents/tabs';
import { useAccountLabel } from '@/agents/words/reads';
import { UnattendedCards } from '@/components/agents/away/UnattendedCards';
import { LearningsCard } from '@/components/agents/learn/LearningsCard';
import type { AgentProfile } from '@axiboard/shared/agent-profile';
import { PERMISSIONS } from '@axiboard/shared/agents-roster-settings';
import { permissionsText } from '@axiboard/shared/agents-words-overview';
import { ReceivesCard } from './ContextPreview';
import { ActionsCard, MemoryCard, NeedsYouCard } from './OverviewCards';
import { Card, words } from './parts';
import { SessionCards } from './SessionCards';

function RunsWith({ agent }: { agent: AgentProfile }) {
  const label = useAccountLabel(agent.claudeConfigDir);
  const cli = AGENT_CLI_LABELS[agent.cli];
  const account = agent.claudeConfigDir ? label : 'Automatic';
  return (
    <Card title="Runs with">
      <Text style={words.text}>
        {cli}, {agent.model || 'default model'}, {agent.effort || 'default'} effort
      </Text>
      <Text style={words.text}>Account: {agent.cli === 'claude' ? account : `${cli} login`}</Text>
      <Text style={words.text}>Permissions: {permissionsText(agent, PERMISSIONS[agent.cli])}</Text>
    </Card>
  );
}

export function OverviewTab({ profile }: AgentTabProps) {
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 48 }}>
      <NeedsYouCard agent={profile} />
      <ActionsCard agent={profile} />
      <LearningsCard profile={profile} />
      <SessionCards agentId={profile.id} />
      <Card title="What it is for">
        <Text style={profile.role ? words.text : words.dim}>{profile.role || 'Not said yet: Settings › What it is for.'}</Text>
      </Card>
      <RunsWith agent={profile} />
      <UnattendedCards profile={profile} />
      <ReceivesCard agent={profile} />
      <MemoryCard agent={profile} />
    </ScrollView>
  );
}
