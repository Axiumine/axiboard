// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { chrome, colors, spacing } from '@/theme';
import type { EditStore } from '@axiboard/shared/overview/edit-store';
import { START_NAMES } from '@axiboard/shared/overview/edit-words';

// What is pressed while an Overview is composed. Each is as high as a finger needs, and says its state with aria-*:
// react-native-web, which draws Axiboard Remote, drops accessibilityState.

/** As high, and as wide, as what a finger presses. */
export const TOUCH = 44;

type Glyph = keyof typeof Ionicons.glyphMap;

type ToolProps = {
  /** What it says, or its name for a screen reader when it is an icon alone. */
  label: string;
  icon?: Glyph;
  iconOnly?: boolean;
  /** The button that ends the edit. */
  isMain?: boolean;
  /** It does nothing now. */
  isOff?: boolean;
  isBusy?: boolean;
  /** A small icon after the text: it opens a choice. */
  after?: Glyph;
  hint?: string;
  onPress: () => void;
};

export function Tool({ label, icon, iconOnly = false, isMain = false, isOff = false, isBusy = false, after, hint, onPress }: ToolProps) {
  const color = isMain ? chrome.button.text : colors.text;
  return (
    <Pressable
      onPress={() => {
        if (!isOff && !isBusy) onPress();
      }}
      style={({ pressed }) => [styles.tool, iconOnly && styles.square, isMain && styles.main, pressed && !isOff && styles.pressed, isOff && styles.off]}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      aria-disabled={isOff || isBusy}
      aria-busy={isBusy}
    >
      {isBusy ? <ActivityIndicator size="small" color={color} /> : null}
      {icon && !isBusy ? <Ionicons name={icon} size={18} color={color} /> : null}
      {iconOnly ? null : (
        <Text style={[styles.toolText, { color }]} numberOfLines={1}>
          {label}
        </Text>
      )}
      {after ? <Ionicons name={after} size={14} color={colors.textFaint} /> : null}
    </Pressable>
  );
}

/** One of a few choices, of which one is on. */
export function Choice({ label, name = label, isOn, onPress }: { label: string; name?: string; isOn: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.choice, isOn && styles.choiceOn, pressed && styles.pressed]} accessibilityRole="radio" accessibilityLabel={name} aria-checked={isOn}>
      <Text style={[styles.choiceText, isOn && styles.choiceTextOn]}>{label}</Text>
    </Pressable>
  );
}

/** The heading of a part of a sheet. */
export const Heading = ({ children }: { children: ReactNode }) => <Text style={styles.heading}>{children}</Text>;

/** The compositions to start from: each takes the place of what is there, and Undo brings that back. */
export function StartRow({ store }: { store: EditStore }) {
  return (
    <View style={styles.start} role="group" aria-label="Start from">
      <Text style={styles.startText}>Start from</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.startChoices}>
        {START_NAMES.map(([from, name]) => (
          <Tool key={from} label={name} hint="Replaces the widgets of this Overview" onPress={() => store.startFrom(from)} />
        ))}
      </ScrollView>
    </View>
  );
}

/** Said in place of the widgets when there are none. */
export const Empty = () => <Text style={styles.empty}>The Overview is empty. Press Add widgets to choose what it shows.</Text>;

const styles = StyleSheet.create({
  tool: { minHeight: TOUCH, minWidth: TOUCH, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: spacing.md, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.06)', flexShrink: 1 },
  square: { paddingHorizontal: 0, flexShrink: 0 },
  main: { backgroundColor: chrome.button.background, flexShrink: 0, ...chrome.button.frame },
  toolText: { fontSize: 15, fontWeight: '600', flexShrink: 1 },
  pressed: { opacity: 0.6 },
  off: { opacity: 0.4 },
  choice: { minHeight: TOUCH, minWidth: 56, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: 10, borderWidth: 1, borderColor: colors.border },
  choiceOn: { borderColor: colors.accent, backgroundColor: 'rgba(128,136,255,0.15)' },
  choiceText: { color: colors.textDim, fontSize: 15 },
  choiceTextOn: { color: colors.text, fontWeight: '600' },
  heading: { color: colors.textDim, fontSize: 13, fontWeight: '600' },
  start: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md },
  startText: { color: colors.textDim, fontSize: 13 },
  startChoices: { gap: spacing.sm },
  empty: { color: colors.textDim, fontSize: 15, textAlign: 'center', paddingVertical: spacing.xl },
});
