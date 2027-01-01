// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is done with a terminal's picture: its size, Ask, Find and the size of its text. A phone has them in a bar over
// the terminal; a computer in the terminal's own top right corner, faint until the pointer is on it.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { MAX_FONT_SIZE, MIN_FONT_SIZE } from '@/terminal/defaults';
import { ON_COMPUTER, SCREEN } from '@/shell/words';
import { colors, spacing } from '@/theme';

const mono = Platform.select({ ios: 'Menlo', default: 'monospace' });

type Props = {
  /** A screen as wide as the computer's terminal has nothing to fit. */
  roomy: boolean;
  fitToPhone: boolean;
  onFit: () => void;
  /** A phone held upright: the switch says only "Fit". */
  narrow: boolean;
  /** Draws the terminal again. */
  onRefresh: () => void;
  /** "120×40"; empty where there is no room for it. */
  size: string;
  /** Without it the computer cannot be asked about a selection. */
  onAsk: (() => void) | undefined;
  finding: boolean;
  onFind: () => void;
  fontSize: number;
  onFont: (delta: number) => void;
};

function Tool({ label, on = false, off = false, expanded, onPress, children }: { label: string; on?: boolean; off?: boolean; expanded?: boolean; onPress: () => void; children: React.ReactNode }) {
  const hint: object = ON_COMPUTER ? { title: label } : {};
  return (
    <Pressable onPress={onPress} disabled={off} style={({ pressed }) => [styles.tool, ON_COMPUTER && styles.small, (pressed || on) && styles.pressed]} accessibilityRole="button" accessibilityLabel={label} accessibilityState={expanded === undefined ? undefined : { expanded }} {...hint}>
      {children}
    </Pressable>
  );
}

function Fit({ fitToPhone, onFit, narrow }: Pick<Props, 'fitToPhone' | 'onFit' | 'narrow'>) {
  const switchRole = { accessibilityRole: 'switch' as const, accessibilityState: { checked: fitToPhone }, accessibilityLabel: 'Fit to phone' };
  if (ON_COMPUTER) {
    const hint: object = { title: `Fit to ${SCREEN}` };
    return (
      <Pressable onPress={onFit} style={({ pressed }) => [styles.tool, styles.small, (pressed || fitToPhone) && styles.pressed]} {...switchRole} accessibilityLabel={`Fit to ${SCREEN}`} {...hint}>
        <Ionicons name="resize-outline" size={15} color={fitToPhone ? colors.accent : colors.textDim} />
      </Pressable>
    );
  }
  return (
    <Pressable onPress={onFit} style={styles.fit} {...switchRole}>
      {/* The row takes the tap (44pt high); the switch only shows the state. */}
      <View pointerEvents="none">
        <Switch value={fitToPhone} trackColor={{ false: colors.raised, true: colors.accent }} thumbColor={Platform.OS === 'android' ? colors.text : undefined} ios_backgroundColor={colors.raised} style={styles.switch} importantForAccessibility="no" />
      </View>
      <Text style={styles.fitText}>{narrow ? 'Fit' : `Fit to ${SCREEN}`}</Text>
    </Pressable>
  );
}

export function TerminalTools({ roomy, fitToPhone, onFit, narrow, onRefresh, size, onAsk, finding, onFind, fontSize, onFont }: Props) {
  const [over, setOver] = useState(false);
  const hover: object = ON_COMPUTER ? { onPointerEnter: () => setOver(true), onPointerLeave: () => setOver(false) } : {};
  const icon = ON_COMPUTER ? 15 : 18;
  return (
    <View style={ON_COMPUTER ? [styles.corner, over && styles.over] : styles.bar} {...hover}>
      {!roomy ? <Fit fitToPhone={fitToPhone} onFit={onFit} narrow={narrow} /> : null}
      {roomy && !ON_COMPUTER ? (
        <Text style={styles.caption} numberOfLines={1}>
          Shows the computer&apos;s terminal at its own size
        </Text>
      ) : null}
      {ON_COMPUTER ? null : <View style={styles.flex} />}
      {size ? <Text style={styles.size}>{size}</Text> : null}
      <Tool label="Refresh the terminal" onPress={onRefresh}>
        <Ionicons name="refresh-outline" size={icon} color={colors.textDim} />
      </Tool>
      {onAsk ? (
        <Tool label="Ask an agent about the selection" onPress={onAsk}>
          <Ionicons name="chatbubble-ellipses-outline" size={icon} color={colors.textDim} />
        </Tool>
      ) : null}
      <Tool label={finding ? 'Close find' : 'Find in terminal'} on={finding} expanded={finding} onPress={onFind}>
        <Ionicons name="search-outline" size={icon} color={finding ? colors.accent : colors.textDim} />
      </Tool>
      <Tool label={`Smaller text, size ${fontSize}`} off={fontSize <= MIN_FONT_SIZE} onPress={() => onFont(-1)}>
        <Text style={[styles.toolText, fontSize <= MIN_FONT_SIZE && styles.off]}>A−</Text>
      </Tool>
      <Tool label={`Larger text, size ${fontSize}`} off={fontSize >= MAX_FONT_SIZE} onPress={() => onFont(1)}>
        <Text style={[styles.toolText, fontSize >= MAX_FONT_SIZE && styles.off]}>A+</Text>
      </Tool>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { height: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  corner: { position: 'absolute', top: 6, right: 14, zIndex: 2, flexDirection: 'row', alignItems: 'center', gap: 2, padding: 2, borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, opacity: 0.7 },
  over: { opacity: 1 },
  flex: { flex: 1 },
  fit: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.xs },
  switch: Platform.OS === 'ios' ? { transform: [{ scale: 0.8 }] } : {},
  fitText: { color: colors.text, fontSize: 15 },
  caption: { flexShrink: 1, color: colors.textFaint, fontSize: 13, paddingHorizontal: spacing.sm },
  size: { color: colors.textFaint, fontFamily: mono, fontSize: 12, marginHorizontal: spacing.xs },
  tool: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  small: { width: 28, height: 28, borderRadius: 6 },
  pressed: { backgroundColor: colors.raised },
  toolText: { color: colors.textDim, fontSize: 15, fontWeight: '600' },
  off: { opacity: 0.35 },
});
