// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputKeyPressEvent } from 'react-native';

import { useDialogRoom } from '@/layout/useModalKeyboard';
import { loadPrefs, savePrefs } from '@/store/prefs';
import { colors, spacing } from '@/theme';
import { matchCommands, recentFirst, usedNow } from '@axiboard/shared/palette-match';
import { usePaletteCommands, type PaletteCommand } from './commands';
import { usePaletteKey } from './key';
import { hidePalette, usePalette } from './store';

/** As typed to list only the open sessions, as on the desktop. */
const SESSIONS = '>!';
const SHOWN = 60;
const PREF = 'commandPaletteRecent';

const recent = (): string[] => {
  const saved = loadPrefs()[PREF];
  return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : [];
};

function rowsFor(query: string, { commands, jumps, sessions }: ReturnType<typeof usePaletteCommands>): PaletteCommand[] {
  if (query.startsWith(SESSIONS)) return matchCommands(sessions, query.slice(SESSIONS.length));
  const typed = query.replace(/^>/, '');
  if (!typed.trim()) return recentFirst(recent(), commands, jumps);
  return matchCommands([...commands, ...jumps], typed);
}

function PaletteBox() {
  const { keyboard } = useDialogRoom();
  const lists = usePaletteCommands();
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const rows = rowsFor(query, lists).slice(0, SHOWN);
  const lit = Math.min(at, Math.max(rows.length - 1, 0));

  const run = (row: PaletteCommand | undefined) => {
    if (!row) return;
    hidePalette();
    savePrefs({ [PREF]: usedNow(recent(), row.id) });
    row.run();
  };
  // The arrows of a computer's keyboard; a device's has Return alone (onSubmitEditing).
  const onKeyPress = (event: TextInputKeyPressEvent) => {
    const { key } = event.nativeEvent;
    const step = key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0;
    if (key === 'Escape') hidePalette();
    if (!step || !rows.length) return;
    event.preventDefault();
    setAt((lit + step + rows.length) % rows.length);
  };

  return (
    <Modal visible transparent animationType="none" onRequestClose={hidePalette} statusBarTranslucent navigationBarTranslucent>
      <Pressable style={styles.backdrop} onPress={hidePalette} accessibilityLabel="Close" />
      <View style={[styles.place, { paddingBottom: keyboard }]} pointerEvents="box-none">
        <View style={styles.box}>
          <TextInput
            value={query}
            onChangeText={(text) => {
              setQuery(text);
              setAt(0);
            }}
            onKeyPress={onKeyPress}
            onSubmitEditing={() => run(rows[lit])}
            autoFocus
            disableFullscreenUI
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="Type a command, or >! for open sessions"
            placeholderTextColor={colors.textFaint}
            style={styles.input}
            accessibilityLabel="Command palette"
          />
          <ScrollView keyboardShouldPersistTaps="handled">
            {rows.map((row, i) => (
              <Pressable key={row.id} onPress={() => run(row)} style={[styles.row, i === lit && styles.lit]} accessibilityRole="button">
                <Text style={styles.label} numberOfLines={1}>
                  {row.label}
                </Text>
                <Text style={styles.group}>{row.group}</Text>
              </Pressable>
            ))}
            {rows.length ? null : <Text style={styles.empty}>No command matches.</Text>}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

/** The command palette, over every screen. */
export function CommandPalette() {
  usePaletteKey();
  const open = usePalette((s) => s.open);
  return open ? <PaletteBox /> : null;
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.4)' },
  place: { flex: 1, alignItems: 'center', paddingTop: 56, paddingHorizontal: spacing.md },
  box: { width: '100%', maxWidth: 560, maxHeight: '80%', backgroundColor: colors.surface, borderRadius: 12, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  input: { color: colors.text, fontSize: 15, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: 10 },
  lit: { backgroundColor: 'rgba(128,136,255,0.18)' },
  label: { flex: 1, color: colors.text, fontSize: 14 },
  group: { color: colors.textFaint, fontSize: 11.5 },
  empty: { color: colors.textFaint, padding: spacing.lg },
});
