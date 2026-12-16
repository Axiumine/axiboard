// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { regions } from '@/app-theme/active';
import { ComputerChoices } from '@/components/ComputerSwitcher';
import { SESSION_MEMORY_MS } from '@/processes/session-memory';
import { useProjectTree } from '@/projects/queries';
import { isLive } from '@/sessions/search-stop';
import { request, useCapability, useConnection } from '@/store/connection';
import { colors } from '@/theme';
import { resourceStatus } from '@axiboard/shared/usage-chart';
import { countsLine } from './counts';
import { STATUS_BAR_HEIGHT } from './look';

const LEVEL = { low: undefined, mid: { color: colors.attention }, high: { color: colors.danger, fontWeight: '700' as const } };

/**
 * The desktop's status bar, along the bottom of the window on a computer: the
 * counts, the memory and the disk of the computer in use (a click opens its
 * Task Manager), and which computer that is, to choose another.
 */
export function StatusBar() {
  const desktop = useConnection((s) => s.desktop);
  const state = useConnection((s) => s.status.state);
  const running = useConnection((s) => Object.values(s.live).filter(isLive).length);
  const online = state === 'online';
  const measures = useCapability('get-process-usage');
  const folders = useQuery({ queryKey: ['projects'], queryFn: () => request('get-projects', [false]), enabled: online });
  const tree = useProjectTree();
  // The Task Manager's query: one measurement serves both.
  const usage = useQuery({
    queryKey: ['process-usage'],
    queryFn: () => request('get-process-usage', [], { timeoutMs: 20000 }),
    enabled: online && measures,
    refetchInterval: SESSION_MEMORY_MS,
    meta: { quiet: true },
  });
  const [choosing, setChoosing] = useState(false);
  if (!desktop) return null;

  const counts = online && folders.data ? countsLine({ running, folders: folders.data, projects: tree.data?.projects ?? [] }) : '';
  const { ram, disk, ramLevel, diskLevel } = resourceStatus(online ? usage.data : null);
  return (
    <View style={styles.bar}>
      <Text style={styles.text} numberOfLines={1}>{counts}</Text>
      {ram || disk ? (
        <Pressable onPress={() => router.navigate('/processes')} style={styles.resources} accessibilityRole="button" accessibilityLabel="Task Manager">
          {counts ? <Text style={styles.text}>·</Text> : null}
          {ram ? <Text style={[styles.text, LEVEL[ramLevel]]}>{ram}</Text> : null}
          {ram && disk ? <Text style={styles.text}>·</Text> : null}
          {disk ? <Text style={[styles.text, LEVEL[diskLevel]]}>{disk}</Text> : null}
        </Pressable>
      ) : null}
      <View style={styles.space} />
      <Pressable onPress={() => setChoosing(true)} style={styles.computer} accessibilityRole="button" accessibilityLabel={`Computer: ${desktop.name}. Choose another`}>
        <View style={[styles.dot, { backgroundColor: online ? colors.running : state === 'connecting' ? colors.attention : colors.danger }]} />
        <Text style={[styles.text, styles.name]} numberOfLines={1}>{online ? desktop.name : `${desktop.name}: ${state === 'connecting' ? 'connecting…' : 'not connected'}`}</Text>
        <Ionicons name="chevron-up" size={12} color={colors.textFaint} />
      </Pressable>
      <ComputerChoices visible={choosing} onClose={() => setChoosing(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    height: STATUS_BAR_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12,
    backgroundColor: regions?.statusBar.background ?? colors.background, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border,
  },
  text: { color: regions?.statusBar.foreground ?? colors.textDim, fontSize: 12.5 },
  resources: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  space: { flex: 1 },
  computer: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '45%' },
  name: { flexShrink: 1 },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
