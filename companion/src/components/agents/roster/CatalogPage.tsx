// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page of an agent of the catalog, before it is anybody's: what it is for, the skills it comes with, its instructions
// and where they were taken from, New session, Ask and Customize. Once it has worked, it is the page of the user's agent.

import { Stack } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAgentRead } from '@/agents/api';
import { useCanAsk } from '@/agents/ask/reads';
import { useCatalogCommands } from '@/agents/roster/useCatalogCommands';
import { AgentBadge } from '@/components/agents/AgentBadge';
import { ConnectionBanner } from '@/components/ConnectionBanner';
import { chrome, colors, spacing } from '@/theme';
import type { CatalogAgent } from '@axiboard/shared/agent-catalog';
import { CATALOG_WORDS, isUsedAgent } from '@axiboard/shared/agents-catalog-list';
import { AgentPage } from './AgentPage';
import { CatalogSkillCard, Origin } from './CatalogSkillCard';

export function CatalogPage({ id }: { id: string }) {
  const read = useAgentRead('get-catalog-agent', [id]);
  const rows = useAgentRead('get-agent-profiles', []);
  const worked = rows.data?.find((row) => row.catalogId === id && isUsedAgent(row));
  if (worked) return <AgentPage id={worked.id} />;
  const why = read.error?.message ?? (!read.online ? 'The computer is not connected.' : null);
  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: read.data?.name ?? 'Agent' }} />
      <ConnectionBanner />
      {read.data ? <Loaded agent={read.data} /> : why ? <Text style={styles.note}>{why}</Text> : <ActivityIndicator color={colors.accent} style={styles.note} />}
    </View>
  );
}

function Loaded({ agent }: { agent: CatalogAgent }) {
  return (
    <ScrollView contentContainerStyle={styles.body}>
      <Head agent={agent} />
      <Text style={styles.text}>{agent.role}</Text>
      <Text style={styles.dim}>{CATALOG_WORDS.about}</Text>
      <Buttons id={agent.id} />
      <Text style={styles.title} accessibilityRole="header">
        {CATALOG_WORDS.skills}
      </Text>
      {agent.skillDetails.length ? agent.skillDetails.map((skill) => <CatalogSkillCard key={skill.name} skill={skill} />) : <Text style={styles.dim}>{CATALOG_WORDS.noSkills}</Text>}
      <Text style={styles.title} accessibilityRole="header">
        {CATALOG_WORDS.instructions}
      </Text>
      <Text style={styles.dim}>{CATALOG_WORDS.origin}</Text>
      <Origin source={agent.source} license={agent.license} />
      <Text style={styles.instructions} selectable>
        {agent.instructions}
      </Text>
    </ScrollView>
  );
}

function Head({ agent }: { agent: CatalogAgent }) {
  const areas = useAgentRead('get-agent-catalog', []).data?.areas;
  const area = areas?.find((one) => one.id === agent.area)?.name ?? agent.area;
  return (
    <View style={styles.head}>
      <AgentBadge icon={agent.icon} color={agent.color} size={44} />
      <View style={styles.headText}>
        <Text style={styles.name} numberOfLines={2}>
          {agent.name}
        </Text>
        <Text style={styles.dim}>
          {CATALOG_WORDS.chip} · {area}
        </Text>
      </View>
    </View>
  );
}

function Buttons({ id }: { id: string }) {
  const { busy, newSession, ask, customize } = useCatalogCommands();
  const canAsk = useCanAsk();
  const state = { disabled: busy };
  return (
    <>
      <View style={styles.actions}>
        <Pressable onPress={() => newSession(id)} disabled={busy} style={[styles.primary, busy && styles.off]} accessibilityRole="button" accessibilityState={state}>
          <Text style={styles.primaryText}>New session</Text>
        </Pressable>
        {canAsk ? (
          <Pressable onPress={() => ask(id)} disabled={busy} style={[styles.secondary, busy && styles.off]} accessibilityRole="button" accessibilityState={state}>
            <Text style={styles.secondaryText}>Ask</Text>
          </Pressable>
        ) : null}
        <Pressable onPress={() => customize(id)} disabled={busy} style={[styles.secondary, busy && styles.off]} accessibilityRole="button" accessibilityHint={CATALOG_WORDS.customizeHint} accessibilityState={state}>
          <Text style={styles.secondaryText}>{CATALOG_WORDS.customize}</Text>
        </Pressable>
      </View>
      <Text style={styles.dim}>{CATALOG_WORDS.customizeHint}</Text>
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  note: { color: colors.textFaint, fontSize: 13, padding: spacing.lg },
  body: { padding: spacing.lg, paddingBottom: 48, gap: spacing.sm },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  headText: { flex: 1, minWidth: 0 },
  name: { color: colors.text, fontSize: 18, fontWeight: '600' },
  text: { color: colors.text, fontSize: 14 },
  dim: { color: colors.textFaint, fontSize: 12, lineHeight: 17 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  primary: { flexGrow: 1, minHeight: 44, justifyContent: 'center', alignItems: 'center', paddingHorizontal: spacing.lg, borderRadius: 10, backgroundColor: chrome.button.background, ...chrome.button.frame },
  primaryText: { color: chrome.button.text, fontSize: 16, fontWeight: '600' },
  secondary: { minHeight: 44, justifyContent: 'center', alignItems: 'center', paddingHorizontal: spacing.lg, borderRadius: 10, borderWidth: 1, borderColor: colors.border },
  secondaryText: { color: colors.text, fontSize: 15 },
  off: { opacity: 0.5 },
  title: { color: colors.textDim, fontSize: 13, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5, paddingTop: spacing.md },
  instructions: { color: colors.text, fontSize: 13, lineHeight: 19 },
});
