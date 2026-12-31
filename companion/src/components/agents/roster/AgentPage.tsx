// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page of an agent that can be changed from here: its head, the desktop's tabs, and the one on show. A tab is built
// when first visited and kept, so that what was typed in it survives a look at another one.

import { Stack, useNavigation } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Keyboard, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useKeyboardState } from 'react-native-keyboard-controller';

import { useAgentRead } from '@/agents/api';
import { AGENT_TABS, agentTabFigures, agentTabOf, type AgentTabKey, type AgentTabProps } from '@/agents/tabs';
import { ActionsTab } from '@/components/agents/actions/ActionsTab';
import { TrialsTab } from '@/components/agents/away/TrialsTab';
import { MemoryTab } from '@/components/agents/knowledge/MemoryTab';
import { SkillsTab } from '@/components/agents/knowledge/SkillsTab';
import { AgentHeader } from '@/components/agents/roster/AgentHeader';
import { SessionsTab } from '@/components/agents/roster/SessionsTab';
import { SettingsTab } from '@/components/agents/roster/SettingsTab';
import { InstructionsTab } from '@/components/agents/words/InstructionsTab';
import { OverviewTab } from '@/components/agents/words/OverviewTab';
import { useAskOnLeave } from '@/components/agents/words/useAskOnLeave';
import { ScreenKeyboardSpacer } from '@/components/composer/ScreenKeyboardSpacer';
import { ConnectionBanner } from '@/components/ConnectionBanner';
import { TabBar } from '@/components/TabBar';
import { isLowWindow, useWindowHeight } from '@/layout/size';
import { colors, spacing } from '@/theme';

const VIEWS: Readonly<Record<AgentTabKey, (props: AgentTabProps) => React.ReactNode>> = {
  overview: OverviewTab,
  instructions: InstructionsTab,
  memory: MemoryTab,
  skills: SkillsTab,
  actions: ActionsTab,
  trials: TrialsTab,
  sessions: SessionsTab,
  settings: SettingsTab,
};

/** The tab on show and those visited; another `asked` in the address shows it. */
function useTabs(asked: string | undefined) {
  const [state, setState] = useState(() => ({ asked, tab: agentTabOf(asked), visited: [agentTabOf(asked)] }));
  const show = (tab: AgentTabKey, next = state.asked) => setState({ asked: next, tab, visited: state.visited.includes(tab) ? state.visited : [...state.visited, tab] });
  if (asked !== state.asked) show(agentTabOf(asked), asked);
  return { tab: state.tab, visited: state.visited, show };
}

/**
 * The head above the tabs, out of sight while a field is typed in: under the keyboard the field would be hidden. In a low
 * window (a phone held sideways) it scrolls, so that the tab keeps most of the room.
 */
function Head(props: React.ComponentProps<typeof AgentHeader>) {
  const typing = useKeyboardState((state) => state.isVisible);
  const height = useWindowHeight();
  const room = isLowWindow(height) ? { maxHeight: Math.round(height * 0.3) } : null;
  return (
    <View style={typing ? styles.hidden : undefined}>
      <ScrollView style={[styles.head, room]}>
        <AgentHeader {...props} />
      </ScrollView>
    </View>
  );
}

/** A phone held sideways leaves a field being typed in no room above the keyboard with the tab bar there too. */
function useTabBarAside(): boolean {
  const typing = useKeyboardState((state) => state.isVisible);
  const height = useWindowHeight();
  return typing && isLowWindow(height);
}

export function AgentPage({ id, asked }: { id: string; asked?: string }) {
  const read = useAgentRead('get-agent-profile', [id]);
  const rows = useAgentRead('get-agent-profiles', []);
  const { tab, visited, show } = useTabs(asked);
  const navigation = useNavigation();
  const aside = useTabBarAside();
  const profile = read.data;
  // From the page, whichever tab was opened first: the desktop asks whenever a draft exists.
  useAskOnLeave(id, profile);
  const row = rows.data?.find((one) => one.id === id);
  if (!profile) {
    const why = read.error?.message ?? (!read.online ? 'The computer is not connected.' : profile === null ? 'This agent is gone.' : null);
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ title: 'Agent' }} />
        <ConnectionBanner />
        {why ? <Text style={styles.note}>{why}</Text> : <ActivityIndicator color={colors.accent} style={styles.note} />}
      </View>
    );
  }
  // A field being typed in is left, so it saves, before another tab comes up.
  const pick = (next: AgentTabKey) => {
    Keyboard.dismiss();
    show(next);
    // The address says the tab on show, so that asking for the one left behind shows it again.
    navigation.setParams({ tab: next } as never);
  };
  const props: AgentTabProps = { profile, row, reload: () => void read.reload() };
  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: profile.name }} />
      <ConnectionBanner />
      <Head profile={profile} row={row} tab={tab} onTab={pick} />
      <View style={aside ? styles.hidden : undefined}>
        <TabBar tabs={AGENT_TABS} active={tab} onChange={pick} meta={agentTabFigures(row)} />
      </View>
      {AGENT_TABS.filter(({ key }) => visited.includes(key)).map(({ key }) => {
        const Body = VIEWS[key];
        return (
          <View key={key} style={key === tab ? styles.pane : styles.hidden}>
            <Body {...props} />
          </View>
        );
      })}
      <ScreenKeyboardSpacer />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  note: { color: colors.textFaint, fontSize: 13, padding: spacing.lg },
  head: { flexGrow: 0 },
  pane: { flex: 1 },
  hidden: { display: 'none' },
});
