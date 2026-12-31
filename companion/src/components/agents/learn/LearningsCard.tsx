// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "From its sessions" on the Overview: what comes back often enough to be worth a note, counted with no model. The note
// is a proposal, to accept or edit in Memory.

import { useNavigation } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { useAgentRead, useAgentSend } from '@/agents/api';
import { Hint, MONO } from '@/components/form';
import { Section } from '@/components/project/Section';
import { useProjectTree } from '@/projects/queries';
import { useConnection } from '@/store/connection';
import type { AgentProfile } from '@axiboard/shared/agent-profile';
import { LEARNINGS_WORDS } from '@axiboard/shared/agents-learn-words';
import type { AgentLearning } from '@axiboard/shared/remote/dto-agents-knowledge';
import { colors, spacing } from '@/theme';
import { QuietButton } from './LearnPage';

function Row({ agentId, learning, project }: { agentId: string; learning: AgentLearning; project: string }) {
  const { projectId, kind, subject, detail, noted } = learning;
  const online = useConnection((s) => s.status.state === 'online');
  const { busy, send } = useAgentSend();
  const navigation = useNavigation();
  const propose = async () => {
    if (await send('propose-agent-note', [agentId, { projectId, kind, subject }])) navigation.setParams({ tab: 'memory' } as never);
  };
  return (
    <View style={styles.row}>
      <Text style={styles.subject} numberOfLines={3}>
        {subject.slice(0, 80)}
      </Text>
      <Hint>
        {detail} · {project}
      </Hint>
      {noted ? <Hint>{LEARNINGS_WORDS.noted}</Hint> : <QuietButton label={LEARNINGS_WORDS.propose} disabled={busy || !online} onPress={() => void propose()} />}
    </View>
  );
}

export function LearningsCard({ profile }: { profile: AgentProfile }) {
  const { data, error } = useAgentRead('get-agent-learnings', [profile.id]);
  const projects = useProjectTree().data?.projects;
  if (!data?.length && !error) return null;
  return (
    <Section title={LEARNINGS_WORDS.title}>
      <View style={styles.body}>
        {error ? <Text style={styles.error}>{error.message}</Text> : <Hint>{LEARNINGS_WORDS.meta}</Hint>}
        {data?.map((learning) => (
          <Row key={`${learning.projectId}:${learning.kind}:${learning.subject}`} agentId={profile.id} learning={learning} project={projects?.find((one) => one.id === learning.projectId)?.name ?? ''} />
        ))}
      </View>
    </Section>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.md },
  row: { gap: spacing.xs },
  subject: { color: colors.text, fontFamily: MONO, fontSize: 12.5 },
  error: { color: colors.danger, fontSize: 13 },
});
