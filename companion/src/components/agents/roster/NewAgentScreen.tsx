// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// New agent: a blank one, one written from a description or a project, an imported one, or one of the ready ones. With a
// proposal handed to it, the proposal to correct and save.

import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack, useNavigation } from 'expo-router';
import { useRef } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAgentRead, useAgentSend } from '@/agents/api';
import { useHandoff } from '@/agents/handoff';
import { useCanEditAgents } from '@/agents/queries';
import { AgentBadge } from '@/components/agents/AgentBadge';
import { ConnectionBanner } from '@/components/ConnectionBanner';
import { useConnection } from '@/store/connection';
import { chrome, colors, spacing } from '@/theme';
import { NEW_AGENT_WORDS } from '@axiboard/shared/agents-roster-list';
import { NewAgentDraft } from './NewAgentDraft';

export function NewAgentScreen() {
  const draft = useHandoff('agentDraft');
  const canEdit = useCanEditAgents();
  const online = useConnection((s) => s.status.state === 'online');
  const without = online ? 'New agents are made in Axiboard on the computer.' : 'The computer is not connected.';
  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: 'New agent' }} />
      <ConnectionBanner />
      {!canEdit ? <Text style={styles.note}>{without}</Text> : draft ? <NewAgentDraft draft={draft} /> : <Ways />}
    </View>
  );
}

/** Makes an agent and shows its Settings; one at a time. */
function useCreate() {
  const { busy, send } = useAgentSend();
  const sending = useRef(false);
  const navigation = useNavigation();
  const create = (templateId?: string) => {
    if (sending.current) return;
    sending.current = true;
    void send('create-agent-profile', [templateId ? { templateId } : {}]).then((made) => {
      sending.current = false;
      // Only over this screen: the user may have gone to another way, or back, while it was made.
      if (made && navigation.isFocused()) router.replace({ pathname: '/agents/[id]', params: { id: made.id, tab: 'settings' } });
    });
  };
  return { busy, create };
}

/** In place of this screen: Back on the agent that was made leads to the list, not here. */
const describe = (mode: 'describe' | 'project') => router.replace({ pathname: '/agents/learn', params: { mode } });

function Ways() {
  const { busy, create } = useCreate();
  // Without the ready ones a blank agent can still be made.
  const templates = useAgentRead('get-agent-templates', []);
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Way icon="sparkles-outline" label={NEW_AGENT_WORDS.blank} disabled={busy} onPress={() => create()} />
      <Way icon="pencil-outline" label={NEW_AGENT_WORDS.describe} disabled={busy} onPress={() => describe('describe')} />
      <Way icon="folder-outline" label={NEW_AGENT_WORDS.project} disabled={busy} onPress={() => describe('project')} />
      <Way icon="document-outline" label={NEW_AGENT_WORDS.import} disabled={busy} onPress={() => router.replace('/agents/import')} />
      {templates.data?.length || templates.loading ? (
        <Text style={styles.title} accessibilityRole="header">
          {NEW_AGENT_WORDS.templates}
        </Text>
      ) : null}
      {templates.loading ? <ActivityIndicator color={colors.accent} /> : null}
      {templates.data?.map((template) => (
        <Pressable key={template.id} onPress={() => create(template.id)} disabled={busy} style={({ pressed }) => [styles.row, pressed && styles.pressed]} accessibilityRole="button">
          <AgentBadge icon={template.icon} color={template.color} />
          <View style={styles.text}>
            <Text style={styles.label}>{template.name}</Text>
            <Text style={styles.hint}>{template.text}</Text>
          </View>
        </Pressable>
      ))}
    </ScrollView>
  );
}

function Way({ icon, label, disabled, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={({ pressed }) => [styles.row, pressed && styles.pressed, disabled && styles.off]} accessibilityRole="button">
      <View style={styles.icon}>
        <Ionicons name={icon} size={18} color={colors.accent} />
      </View>
      <Text style={[styles.label, styles.text]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { paddingBottom: 48 },
  note: { color: colors.textFaint, fontSize: 13, padding: spacing.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 52, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  pressed: { backgroundColor: chrome.list.pressed ?? colors.surface },
  off: { opacity: 0.5 },
  icon: { width: 32, alignItems: 'center' },
  text: { flex: 1, minWidth: 0 },
  label: { color: colors.text, fontSize: 15 },
  hint: { color: colors.textFaint, fontSize: 12 },
  title: { color: colors.textDim, fontSize: 13, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5, paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.sm },
});
