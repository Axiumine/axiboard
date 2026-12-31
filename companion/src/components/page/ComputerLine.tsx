// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { useStatusBarShown } from '@/computer/StatusBar';
import { useConnection } from '@/store/connection';
import { chrome, colors, spacing } from '@/theme';
import { ComputerSheet } from './ComputerSheet';
import { HeaderFigures } from './HeaderFigures';

// The thin line of the computer in use, on every page of the phone: its name (a tap opens its sheet), then the figures of
// the Task Manager and of Stats. Where there is a status bar (a computer, DeX), the pages
// inside leave it to that.

/** The computer's name and whether it is connected. */
function ComputerName() {
  const desktop = useConnection((s) => s.desktop);
  const online = useConnection((s) => s.status.state === 'online');
  const [open, setOpen] = useState(false);
  if (!desktop) return null;
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        hitSlop={{ bottom: 14 }}
        style={({ pressed }) => [styles.computer, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`Computer: ${desktop.name}, ${online ? 'connected' : 'not connected'}`}
        accessibilityHint="Task Manager, Stats and the other computers"
      >
        <View style={[styles.dot, { backgroundColor: online ? colors.running : colors.danger }]} />
        <Text style={styles.name} numberOfLines={1}>
          {online ? desktop.name : `${desktop.name} · not connected`}
        </Text>
        <Ionicons name="chevron-down" size={13} color={colors.textDim} />
      </Pressable>
      <ComputerSheet visible={open} onClose={() => setOpen(false)} />
    </>
  );
}

export function ComputerLine({ style }: { style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.line, style]} pointerEvents="box-none">
      <ComputerName />
      <HeaderFigures />
    </View>
  );
}

/** The line of a page inside, a project or a session: not where the status bar is, which says it on every page. */
export function InnerLine({ style }: { style?: StyleProp<ViewStyle> }) {
  const paired = useConnection((s) => !!s.desktop);
  const inBar = useStatusBarShown();
  return paired && !inBar ? <ComputerLine style={style} /> : null;
}

/** The line under a header that is not drawn here: the system's, over the other pages inside. */
export function UnderHeader({ children }: { children: ReactNode }) {
  return (
    <View style={styles.screen}>
      <InnerLine style={styles.strip} />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  line: { flexDirection: 'row', alignItems: 'center', minHeight: 24, gap: 10, paddingHorizontal: spacing.lg },
  strip: { minHeight: 28, backgroundColor: chrome.header.background, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  computer: { flexDirection: 'row', alignItems: 'center', flexShrink: 1, minWidth: 0, minHeight: 24, gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  name: { flexShrink: 1, color: colors.textDim, fontSize: 13, lineHeight: 16, includeFontPadding: false },
  pressed: { opacity: 0.5 },
});
