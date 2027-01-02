// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The head of the session map: back, Export, and how it is shown.
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useContext, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Sheet } from '@/components/Sheet';
import { homeHref } from '@/needs/home';
import type { ExportKind } from '@/session-map/export';
import type { MapMode } from '@/session-map/prefs';
import { ON_COMPUTER } from '@/shell/words';
import { chrome, colors, spacing } from '@/theme';
import { InWindow } from '@/windows/in-window';
import { openWindow, useCanOpenWindows } from '@/windows/open';
import { WindowPin } from '@/windows/WindowPin';

const MODES: readonly (readonly [MapMode, string, keyof typeof Ionicons.glyphMap])[] = [
  ['map', 'Map', 'git-network-outline'],
  ['tree', 'Tree', 'list-outline'],
];

function close() {
  if (router.canGoBack()) router.back();
  else router.replace(homeHref);
}

function Export({ onExport }: { onExport: (kind: ExportKind) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable onPress={() => setOpen(true)} style={({ pressed }) => [styles.button, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel="Export">
        <Ionicons name="download-outline" size={19} color={colors.textDim} />
      </Pressable>
      <Sheet
        visible={open}
        title="Export what is in sight"
        options={[
          { label: 'SVG', hint: 'sharp at any size', onPress: () => onExport('svg') },
          { label: 'PNG', hint: 'a picture', onPress: () => onExport('png') },
          { label: 'Markdown', hint: 'an indented list', onPress: () => onExport('md') },
        ]}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

/** The map in a window of its own, in place of this one. */
function popOut() {
  openWindow({ kind: 'session-map' });
  close();
}

export function MapHeader({ mode, onMode, onExport }: { mode: MapMode; onMode: (mode: MapMode) => void; onExport: (kind: ExportKind) => void }) {
  const { top } = useSafeAreaInsets();
  const isInWindow = useContext(InWindow);
  const canPopOut = useCanOpenWindows() && !isInWindow;
  return (
    <View style={[styles.header, { paddingTop: top + spacing.xs }]}>
      {isInWindow ? null : (
        <Pressable onPress={close} style={styles.button} accessibilityRole="button" accessibilityLabel="Back">
          <Ionicons name="chevron-back" size={22} color={chrome.header.text} />
        </Pressable>
      )}
      <Text style={[styles.title, isInWindow && styles.alone]} numberOfLines={1} maxFontSizeMultiplier={1.4} accessibilityRole="header">
        Session map
      </Text>
      <Export onExport={onExport} />
      <WindowPin />
      {canPopOut ? (
        <Pressable onPress={popOut} style={({ pressed }) => [styles.button, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel="Open in a window of its own">
          <Ionicons name="open-outline" size={18} color={colors.textDim} />
        </Pressable>
      ) : null}
      <View style={styles.modes} accessibilityRole="tablist">
        {MODES.map(([key, label, icon]) => {
          const on = key === mode;
          return (
            <Pressable key={key} onPress={() => onMode(key)} style={[styles.mode, on && styles.on]} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: on }}>
              <Ionicons name={icon} size={15} color={on ? colors.text : colors.textDim} />
              <Text style={[styles.word, on && styles.wordOn]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const SIDE = ON_COMPUTER ? 30 : 44;

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.sm, paddingBottom: spacing.xs, backgroundColor: chrome.header.background, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  button: { width: SIDE, height: SIDE, alignItems: 'center', justifyContent: 'center', borderRadius: 7 },
  pressed: { opacity: 0.6 },
  title: { flex: 1, color: chrome.header.text, fontSize: ON_COMPUTER ? 14 : 17, fontWeight: '600' },
  alone: { paddingStart: spacing.sm },
  modes: { flexDirection: 'row', padding: 2, borderRadius: 9, backgroundColor: colors.surface },
  mode: { height: ON_COMPUTER ? 26 : 40, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, borderRadius: 7 },
  on: { backgroundColor: 'rgba(128,136,255,0.22)' },
  word: { color: colors.textDim, fontSize: 13 },
  wordOn: { color: colors.text, fontWeight: '600' },
});
