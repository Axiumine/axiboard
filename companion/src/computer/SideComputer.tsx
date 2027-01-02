// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ComputerChoices } from '@/components/ComputerSwitcher';
import { COLUMN } from '@/layout/sidebar';
import { useConnection } from '@/store/connection';
import { colors } from '@/theme';
import { connectionWords } from './connection-words';

function About({ name, words, dot, isOnline }: { name: string; words: string; dot: string; isOnline: boolean }) {
  return (
    <>
      <View style={styles.about}>
        <Text style={styles.name} numberOfLines={1}>
          {name}
        </Text>
        <View style={styles.line}>
          <View style={[styles.dot, { backgroundColor: dot }]} />
          <Text style={[styles.state, !isOnline && { color: dot }]} numberOfLines={1}>
            {words}
          </Text>
        </View>
      </View>
      <Ionicons name="chevron-expand" size={15} color={colors.textDim} />
    </>
  );
}

/** On top of the sidebar: the computer in use, how it is reached, and a press to use another. `isIcon`: in the column of a compact sidebar. */
export function SideComputer({ isIcon = false }: { isIcon?: boolean }) {
  const desktop = useConnection((s) => s.desktop);
  const status = useConnection((s) => s.status);
  const since = useConnection((s) => s.offlineSince);
  const [choosing, setChoosing] = useState(false);
  if (!desktop) return null;
  const words = connectionWords(status, desktop, since);
  const dot = status.state === 'online' ? colors.running : status.state === 'connecting' ? colors.attention : colors.danger;
  return (
    <>
      <Pressable onPress={() => setChoosing(true)} style={isIcon ? styles.icon : styles.box} accessibilityRole="button" accessibilityLabel={`Computer: ${desktop.name}, ${words}. Choose another`}>
        <Ionicons name="desktop-outline" size={20} color={colors.text} />
        {isIcon ? <View style={[styles.dot, styles.onIcon, { backgroundColor: dot }]} /> : <About name={desktop.name} words={words} dot={dot} isOnline={status.state === 'online'} />}
      </Pressable>
      <ComputerChoices visible={choosing} onClose={() => setChoosing(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  icon: { width: COLUMN, height: 38, alignItems: 'center', justifyContent: 'center' },
  onIcon: { position: 'absolute', right: 8, bottom: 8 },
  about: { flex: 1, minWidth: 0, gap: 2 },
  name: { color: colors.text, fontSize: 15, fontWeight: '700' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  state: { flexShrink: 1, color: colors.textDim, fontSize: 12 },
});
