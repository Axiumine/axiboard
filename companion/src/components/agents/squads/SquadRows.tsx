// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The squads in a list, as the desktop's: each with what it is for, its members under it once opened, a start and a menu.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useStartProjects } from '@/agents/learn/useLearnChoices';
import { openSquad, startSquad, useSquadCommands } from '@/agents/squads/useSquadCommands';
import { Sheet } from '@/components/Sheet';
import { SectionLink } from '@/components/project/Section';
import { chrome, colors, spacing } from '@/theme';
import type { SquadRow } from '@axiboard/shared/agent-squads';
import { squadLine, squadMark, squadProblems } from '@axiboard/shared/agents-squads-text';

export function SquadRows({ squads }: { squads: readonly SquadRow[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const [menu, setMenu] = useState<SquadRow | null>(null);
  const [starting, setStarting] = useState<SquadRow | null>(null);
  const { squadMenu } = useSquadCommands();
  const { choices } = useStartProjects();
  // With one project there is nothing to choose.
  const start = (squad: SquadRow) => (choices.length === 1 ? startSquad(squad.id, choices[0]!.key) : setStarting(squad));
  return (
    <>
      {squads.map((squad) => (
        <Row key={squad.id} squad={squad} isOpen={open === squad.id} onToggle={() => setOpen(open === squad.id ? null : squad.id)} onMenu={() => setMenu(squad)} onStart={squad.problem || !choices.length ? null : () => start(squad)} />
      ))}
      <Sheet visible={!!menu} title={menu?.name} options={menu ? squadMenu(menu) : []} onClose={() => setMenu(null)} />
      <Sheet visible={!!starting} title={`New squad: ${starting?.name ?? ''}`} options={choices.map(({ key, label }) => ({ label, onPress: () => startSquad(starting!.id, key) }))} onClose={() => setStarting(null)} />
    </>
  );
}

type RowProps = { squad: SquadRow; isOpen: boolean; onToggle: () => void; onMenu: () => void; onStart: (() => void) | null };

function Row({ squad, isOpen, onToggle, onMenu, onStart }: RowProps) {
  const mark = squadMark(squad.origin);
  return (
    <View style={styles.entry}>
      <View style={styles.row}>
        <Pressable onPress={onToggle} onLongPress={onMenu} style={({ pressed }) => [styles.main, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={`${squad.name}, ${mark}, ${squad.purpose}`} accessibilityState={{ expanded: isOpen }}>
          <Ionicons name={isOpen ? 'chevron-down' : 'chevron-forward'} size={16} color={colors.textFaint} />
          <View style={styles.text}>
            <Text style={styles.name}>
              {squad.name} <Text style={styles.meta}>{mark}</Text>
            </Text>
            <Text style={styles.meta} numberOfLines={isOpen ? undefined : 2}>
              {squad.purpose}
            </Text>
          </View>
        </Pressable>
        {onStart ? (
          <Pressable onPress={onStart} style={styles.side} accessibilityRole="button" accessibilityLabel={`New squad: ${squad.name}`}>
            <Ionicons name="add" size={20} color={colors.accent} />
          </Pressable>
        ) : null}
        <Pressable onPress={onMenu} style={styles.side} accessibilityRole="button" accessibilityLabel={`More for ${squad.name}`}>
          <Ionicons name="ellipsis-horizontal" size={18} color={colors.textDim} />
        </Pressable>
      </View>
      {isOpen ? <Members squad={squad} /> : null}
    </View>
  );
}

function Members({ squad }: { squad: SquadRow }) {
  return (
    <View style={styles.members}>
      <Text style={styles.meta}>{`@${squad.id} · ${squadLine(squad)}`}</Text>
      {squadProblems(squad).map((problem) => (
        <Text key={problem} style={styles.problem}>
          {problem}
        </Text>
      ))}
      {squad.members.map((member) => (
        <View key={member.slug || member.name}>
          <Text style={styles.member}>{member.name}</Text>
          <Text style={styles.meta}>{member.part || member.role}</Text>
        </View>
      ))}
      <SectionLink label="Edit…" onPress={() => openSquad(squad.id)} />
    </View>
  );
}

const styles = StyleSheet.create({
  entry: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  row: { flexDirection: 'row', alignItems: 'center' },
  main: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md, paddingLeft: spacing.lg },
  pressed: { backgroundColor: chrome.list.pressed ?? colors.surface },
  side: { width: 44, minHeight: 56, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0, gap: 2 },
  name: { color: colors.text, fontSize: 15 },
  meta: { color: colors.textFaint, fontSize: 12, lineHeight: 17 },
  members: { gap: spacing.sm, paddingLeft: spacing.lg + 28, paddingRight: spacing.lg, paddingBottom: spacing.md },
  member: { color: colors.text, fontSize: 13 },
  problem: { color: colors.attention, fontSize: 13, lineHeight: 18 },
});
