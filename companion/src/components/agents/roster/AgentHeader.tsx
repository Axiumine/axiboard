// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The head of an agent's page: its mark (which opens the choice of icon and color), name and state, what it runs on, and
// what can be done with it.

import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';

import { agentsHref } from '@/agents/routes';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAgentSend } from '@/agents/api';
import { AGENT_CLI_LABELS } from '@/agents/model';
import { useAgentAccounts } from '@/agents/roster/useAgentAccounts';
import { startSession, useAgentCommands } from '@/agents/roster/useAgentCommands';
import { useSessionFacts } from '@/agents/roster/useSessionFacts';
import type { AgentTabKey, AgentTabProps } from '@/agents/tabs';
import { ScheduleAgentButton } from '@/components/agents/actions/ScheduleAgentButton';
import { AgentBadge } from '@/components/agents/AgentBadge';
import { AskAgentButton } from '@/components/agents/ask/AskAgentButton';
import { HandOverAgentButton } from '@/components/agents/away/HandOverAgentButton';
import { Sheet } from '@/components/Sheet';
import { chrome, colors, spacing } from '@/theme';
import type { AgentProfile } from '@axiboard/shared/agent-profile';
import { agentStateOf, whyNotStartable, type AgentStateTone } from '@axiboard/shared/agents-roster-list';
import { LookPicker } from './LookPicker';

type Props = Pick<AgentTabProps, 'profile' | 'row'> & { tab: AgentTabKey; onTab: (tab: AgentTabKey) => void };

const TONES: Readonly<Record<AgentStateTone, string>> = { done: colors.textFaint, snoozed: colors.attention, active: colors.running, '': colors.textDim };

export function AgentHeader({ profile, row, tab, onTab }: Props) {
  return (
    <View style={styles.head}>
      <Title profile={profile} row={row} />
      <Chips profile={profile} onAccount={() => onTab('settings')} />
      <Buttons profile={profile} />
      {!profile.approved && tab !== 'overview' ? (
        <Pressable onPress={() => onTab('overview')} style={styles.approve} accessibilityRole="button">
          <Text style={styles.approveText}>Not approved: read it and approve it on Overview</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function Title({ profile, row }: Pick<Props, 'profile' | 'row'>) {
  const [picking, setPicking] = useState(false);
  const { busy, send } = useAgentSend();
  const { isAgentAwaiting, isAgentBusy } = useSessionFacts();
  const state = agentStateOf(profile, row, isAgentBusy(profile.id), isAgentAwaiting(profile.id));
  return (
    <View style={styles.title}>
      <Pressable onPress={() => setPicking(true)} style={styles.mark} accessibilityRole="button" accessibilityLabel="Icon and color">
        <AgentBadge icon={profile.icon} color={profile.color} size={44} />
      </Pressable>
      <View style={styles.text}>
        <Text style={styles.name} numberOfLines={2}>
          {profile.name}
        </Text>
        <Text style={[styles.state, { color: TONES[state.tone] }]}>{state.text}</Text>
        {profile.role ? <Text style={styles.role}>{profile.role}</Text> : null}
      </View>
      <Sheet visible={picking} title="Icon and color" onClose={() => setPicking(false)} closeLabel="Done">
        <View style={styles.picker}>
          <LookPicker icon={profile.icon} color={profile.color} disabled={busy} onPick={(change) => void send('update-agent-profile', [profile.id, change])} />
        </View>
      </Sheet>
    </View>
  );
}

function Chips({ profile, onAccount }: { profile: AgentProfile; onAccount: () => void }) {
  const accounts = useAgentAccounts();
  const runsWith = [AGENT_CLI_LABELS[profile.cli], profile.model || 'default model', profile.effort].filter(Boolean).join(' · ');
  const known = accounts.find((account) => account.id === profile.claudeConfigDir);
  const account = profile.claudeConfigDir ? (known?.label ?? profile.claudeConfigDir) : 'Automatic account';
  const login = profile.cli === 'claude' ? account : `${AGENT_CLI_LABELS[profile.cli]} login`;
  return (
    <View style={styles.chips}>
      <Text style={styles.meta}>{runsWith}</Text>
      <Pressable onPress={onAccount} style={styles.account} accessibilityRole="button" accessibilityLabel={`Account: ${login}`}>
        <Text style={styles.accountText}>{login}</Text>
      </Pressable>
    </View>
  );
}

function Buttons({ profile }: { profile: AgentProfile }) {
  const [more, setMore] = useState(false);
  const { manage } = useAgentCommands(() => (router.canGoBack() ? router.back() : router.replace(agentsHref)));
  const why = whyNotStartable(profile);
  return (
    <>
      <View style={styles.actions}>
        <Pressable onPress={() => startSession(profile.id)} disabled={!!why} style={[styles.primary, !!why && styles.off]} accessibilityRole="button" accessibilityHint={why || undefined} accessibilityState={{ disabled: !!why }}>
          <Text style={styles.primaryText}>New session</Text>
        </Pressable>
        <AskAgentButton profile={profile} />
        <ScheduleAgentButton profile={profile} />
        <HandOverAgentButton profile={profile} />
        <Pressable onPress={() => setMore(true)} style={styles.more} accessibilityRole="button" accessibilityLabel="More">
          <Ionicons name="ellipsis-horizontal" size={20} color={colors.text} />
        </Pressable>
      </View>
      {why ? <Text style={styles.meta}>{why}</Text> : null}
      <Sheet visible={more} title={profile.name} options={manage(profile)} onClose={() => setMore(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  head: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: spacing.sm },
  title: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  mark: { minWidth: 44, minHeight: 44 },
  text: { flex: 1, minWidth: 0 },
  name: { color: colors.text, fontSize: 17, fontWeight: '600' },
  state: { fontSize: 12, fontWeight: '600' },
  role: { color: colors.textDim, fontSize: 15 },
  picker: { padding: spacing.lg },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  meta: { color: colors.textFaint, fontSize: 12 },
  account: { minHeight: 44, justifyContent: 'center' },
  accountText: { color: colors.accent, fontSize: 12, fontWeight: '600' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  primary: { flexGrow: 1, minHeight: 44, justifyContent: 'center', alignItems: 'center', paddingHorizontal: spacing.lg, borderRadius: 10, backgroundColor: chrome.button.background, ...chrome.button.frame },
  off: { opacity: 0.5 },
  primaryText: { color: chrome.button.text, fontSize: 17, fontWeight: '600' },
  more: { width: 44, height: 44, borderRadius: 10, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  approve: { minHeight: 44, justifyContent: 'center' },
  approveText: { color: colors.attention, fontSize: 13 },
});
