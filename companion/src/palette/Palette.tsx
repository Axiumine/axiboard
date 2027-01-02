// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Text, View, type TextInputKeyPressEvent } from 'react-native';

import { VoiceInput } from '@/components/voice-field/VoiceInput';
import { useDialogRoom } from '@/layout/useModalKeyboard';
import { loadPrefs, savePrefs } from '@/store/prefs';
import { ON_COMPUTER } from '@/shell/words';
import { colors, spacing } from '@/theme';
import { matchCommands, recentFirst, usedNow } from '@axiboard/shared/palette-match';
import { keysText } from './command';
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

/**
 * A command picked: one with choices lists them, one that needs a name asks for it in the same field, any other runs and the
 * palette closes. \`level\` is what is listed now, when it is not every command.
 */
function useLevels() {
  const [level, setLevel] = useState<{ rows: PaletteCommand[] } | { ask: NonNullable<PaletteCommand['ask']> } | null>(null);
  const pick = (row: PaletteCommand) => {
    if (row.choices) {
      setLevel({ rows: [] });
      row.choices().then(
        (rows) => setLevel({ rows }),
        (err: Error) => Alert.alert(row.label, err.message),
      );
      return true;
    }
    if (row.ask) setLevel({ ask: row.ask });
    return !!row.ask;
  };
  return { level, pick };
}

function PaletteBox() {
  const { keyboard } = useDialogRoom();
  const lists = usePaletteCommands();
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const { level, pick } = useLevels();
  const asking = level && 'ask' in level ? level.ask : null;
  const listed = level && 'rows' in level ? level.rows : null;
  const rows = asking ? [] : (listed ? matchCommands(listed, query) : rowsFor(query, lists)).slice(0, SHOWN);
  const lit = Math.min(at, Math.max(rows.length - 1, 0));

  const run = (row: PaletteCommand | undefined) => {
    if (!row) return;
    // A choice of a command is not remembered: the command is.
    if (!listed) savePrefs({ [PREF]: usedNow(recent(), row.id) });
    if (pick(row)) {
      setQuery('');
      setAt(0);
      return;
    }
    hidePalette();
    row.run();
  };
  const submit = () => {
    if (!asking) return run(rows[lit]);
    if (!query.trim()) return;
    hidePalette();
    asking.run(query.trim());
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
          <VoiceInput
            value={query}
            onChangeText={(text) => {
              setQuery(text);
              setAt(0);
            }}
            onKeyPress={onKeyPress}
            onSubmitEditing={submit}
            autoFocus
            disableFullscreenUI
            autoCapitalize="none"
            autoCorrect={false}
            placeholder={asking ? `${asking.title}, then Return` : 'Type a command, or >! for open sessions'}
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
                {ON_COMPUTER && row.keys ? <Text style={styles.keys}>{keysText(row.keys, navigator.platform)}</Text> : null}
              </Pressable>
            ))}
            {rows.length || asking ? null : <Text style={styles.empty}>No command matches.</Text>}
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
  box: { width: '100%', maxWidth: 560, maxHeight: '80%', backgroundColor: colors.surface, borderRadius: 10, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  input: { color: colors.text, fontSize: 15, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: 10 },
  lit: { backgroundColor: 'rgba(128,136,255,0.18)' },
  label: { flex: 1, color: colors.text, fontSize: 15 },
  group: { color: colors.textFaint, fontSize: 12 },
  keys: { color: colors.textDim, fontSize: 12, minWidth: 56, textAlign: 'right' },
  empty: { color: colors.textFaint, padding: spacing.lg },
});
