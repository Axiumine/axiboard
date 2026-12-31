// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a new session of an agent is told in a project (get-agent-context): the card of the Overview, with how much each
// part weighs, and the sheet with the exact text.

import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { create } from 'zustand';

import { useAgentRead } from '@/agents/api';
import { AGENT_CLI_LABELS } from '@/agents/model';
import { startProjects } from '@/agents/actions/data';
import { ActivityButton } from '@/components/activity/ActivityParts';
import { MONO, SelectRow } from '@/components/form';
import { Sheet } from '@/components/Sheet';
import { useProjectTree } from '@/projects/queries';
import { colors, spacing } from '@/theme';
import type { AgentProfile } from '@axiboard/shared/agent-profile';
import { CLI_GUIDES, contextParts } from '@axiboard/shared/agents-words-context';
import { Bar, Card, words } from './parts';

/** The project the text is read for, the same in the card and the sheet; '' for none. */
const useContextProject = create(() => ({ projectId: '' }));

const count = (characters: number): string => `${characters.toLocaleString('en-US')} characters`;

function useAgentContext(agentId: string) {
  const projectId = useContextProject((state) => state.projectId);
  const read = useAgentRead('get-agent-context', [agentId, projectId || null]);
  const why = read.error?.message ?? (read.data ? '' : read.online ? 'Loading…' : 'The computer is not connected.');
  return { text: read.data?.text ?? '', why };
}

function ProjectPick() {
  const projectId = useContextProject((state) => state.projectId);
  const projects = useProjectTree().data?.projects ?? [];
  const choices = [{ key: '', label: 'No project' }, ...startProjects(projects).map((project) => ({ key: project.id, label: project.name }))];
  return <SelectRow title="Project" choices={choices} selected={projectId} onSelect={(key) => useContextProject.setState({ projectId: key })} />;
}

function Parts({ text }: { text: string }) {
  return contextParts(text).map((part) => (
    <View key={part.label} style={styles.part} accessible accessibilityLabel={`${part.label}: ${count(part.characters)}`}>
      <View style={styles.line}>
        <Text style={[words.dim, styles.flex]}>{part.label}</Text>
        <Text style={words.meta}>{part.characters.toLocaleString('en-US')}</Text>
      </View>
      <Bar percent={(part.characters / text.length) * 100} />
    </View>
  ));
}

export function ExactTextSheet({ agent, visible, onClose }: { agent: AgentProfile; visible: boolean; onClose: () => void }) {
  return (
    <Sheet visible={visible} title="The exact text" closeLabel="Close" onClose={onClose}>
      {visible ? <ExactText agent={agent} /> : null}
    </Sheet>
  );
}

function ExactText({ agent }: { agent: AgentProfile }) {
  const { text, why } = useAgentContext(agent.id);
  return (
    <View style={styles.sheet}>
      <ProjectPick />
      <Text style={words.meta}>{why || `${count(text.length)}, from what is saved.`}</Text>
      <Parts text={text} />
      <Text style={styles.exact} selectable>
        {text}
      </Text>
    </View>
  );
}

/** The Overview's card. */
export function ReceivesCard({ agent }: { agent: AgentProfile }) {
  const { text, why } = useAgentContext(agent.id);
  const [isShown, setShown] = useState(false);
  return (
    <Card title="What this agent receives" meta={text ? count(text.length) : ''}>
      <Text style={words.dim}>{why || `Added to what ${AGENT_CLI_LABELS[agent.cli]} already reads: ${CLI_GUIDES[agent.cli]} and the project stay as they are.`}</Text>
      <Parts text={text} />
      <ProjectPick />
      <View style={words.buttons}>
        <ActivityButton label="See the exact text" onPress={() => setShown(true)} />
      </View>
      <ExactTextSheet agent={agent} visible={isShown} onClose={() => setShown(false)} />
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  part: { marginTop: spacing.sm },
  line: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  sheet: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg, gap: spacing.sm },
  exact: { color: colors.text, fontFamily: MONO, fontSize: 12, lineHeight: 17, marginTop: spacing.sm },
});
