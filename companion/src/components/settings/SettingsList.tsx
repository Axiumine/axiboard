// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings on a phone: the pages in groups, each with what is inside, and the bar over the one that is open.
import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { IndexGroup, IndexKey } from '@/settings/index-groups';
import { chrome, colors, spacing } from '@/theme';

type Icon = ComponentProps<typeof Ionicons>['name'];

const PAGES: Record<IndexKey, { icon: Icon; inside: string }> = {
  computer: { icon: 'desktop-outline', inside: 'Paired computers, this phone’s notifications' },
  application: { icon: 'browsers-outline', inside: 'Theme, fonts, session list, projects folder' },
  notifications: { icon: 'notifications-outline', inside: 'What you are told, and where' },
  shortcuts: { icon: 'keypad-outline', inside: 'The keys of the computer’s commands' },
  editor: { icon: 'code-slash-outline', inside: 'Minimap, whitespace, Vim mode' },
  agents: { icon: 'terminal-outline', inside: 'Claude Code, Codex, OpenCode, accounts' },
  improver: { icon: 'sparkles-outline', inside: 'Model and templates' },
  voice: { icon: 'mic-outline', inside: 'Dictation, language, engines' },
  features: { icon: 'options-outline', inside: 'Sessions, chat, projects, schedules' },
  knowledge: { icon: 'git-network-outline', inside: 'The code graph: program and indexing' },
  squads: { icon: 'people-outline', inside: 'Squads, agents for the sessions, JSON files' },
  installers: { icon: 'download-outline', inside: 'Entries, install prompt, import and export' },
};

export function SettingsList({ groups, onOpen }: { groups: readonly IndexGroup[]; onOpen: (key: IndexKey) => void }) {
  return (
    <ScrollView style={styles.list} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {groups.map((group) => (
        <View key={group.name} style={styles.group}>
          {/* The computer comes first and alone: its name says enough. */}
          {group.name === 'Connection' ? null : (
            <Text style={styles.groupName} accessibilityRole="header">
              {group.name}
            </Text>
          )}
          <View style={styles.card}>
            {group.items.map((item, index) => (
              <Pressable key={item.key} onPress={() => onOpen(item.key)} style={({ pressed }) => [styles.row, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={item.label} accessibilityHint={PAGES[item.key].inside}>
                <Ionicons name={PAGES[item.key].icon} size={20} color={colors.textDim} />
                <View style={[styles.words, index > 0 && styles.ruled]}>
                  <View style={styles.texts}>
                    <Text style={styles.label}>{item.label}</Text>
                    <Text style={styles.inside}>{PAGES[item.key].inside}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={colors.textFaint} />
                </View>
              </Pressable>
            ))}
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

export function SettingsPageBar({ title, onBack }: { title: string; onBack: () => void }) {
  const { top } = useSafeAreaInsets();
  return (
    <View style={[styles.bar, { paddingTop: top + spacing.sm }]}>
      <Pressable onPress={onBack} style={({ pressed }) => [styles.back, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel="Back to Settings">
        <Ionicons name="chevron-back" size={24} color={chrome.header.text} />
      </Pressable>
      <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
        {title}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { flex: 1 },
  content: { padding: spacing.md, gap: spacing.lg, paddingBottom: 48 },
  group: { gap: spacing.sm },
  groupName: { color: colors.textDim, fontSize: 15, fontWeight: '600', paddingHorizontal: spacing.sm },
  card: { borderRadius: 10, backgroundColor: colors.raised, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingStart: spacing.lg },
  words: { flex: 1, minWidth: 0, minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm, paddingEnd: spacing.md },
  ruled: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  texts: { flex: 1, minWidth: 0, gap: 2 },
  label: { color: colors.text, fontSize: 16 },
  inside: { color: colors.textDim, fontSize: 13 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.sm, paddingBottom: spacing.sm, backgroundColor: chrome.header.background },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, color: chrome.header.text, fontSize: 18, fontWeight: '700' },
  pressed: { opacity: 0.5 },
});
