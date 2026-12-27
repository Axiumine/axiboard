// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { createContext, useContext, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { openGenUi } from '@/genui/store';
import { useCapability } from '@/store/connection';
import { colors, spacing } from '@/theme';
import type { GenUiRef } from '@axiboard/shared/chat/genui';

/** The session of the conversation on screen, which an interface's answers go to. */
export const ChatSessionContext = createContext<string | null>(null);

/**
 * A show_ui call in the conversation: its title, the interface on a screen of
 * its own (drawn by the computer's renderer, when it offers its page), and its
 * source.
 */
export function GenUiCard({ ui }: { ui: GenUiRef }) {
  const sessionId = useContext(ChatSessionContext);
  const drawn = useCapability('get-gen-ui-page');
  const [showSource, setShowSource] = useState(false);
  const failed = ui.error !== null;
  return (
    <View style={styles.card}>
      <Text style={styles.label}>Interactive UI</Text>
      <Text style={styles.title}>{ui.title}</Text>
      {failed ? (
        <Text style={styles.error} accessibilityRole="alert">
          {ui.error}
        </Text>
      ) : null}
      {ui.running ? <Text style={styles.note}>Preparing the interface…</Text> : null}
      {!drawn && !failed ? <Text style={styles.note}>Update Axiboard on the computer to see it here.</Text> : null}
      <View style={styles.buttons}>
        {drawn && !failed && !ui.running ? (
          <Pressable onPress={() => openGenUi({ title: ui.title, source: ui.source, sessionId })} style={styles.button} accessibilityRole="button">
            <Text style={styles.buttonText}>Open</Text>
          </Pressable>
        ) : null}
        <Pressable onPress={() => setShowSource(!showSource)} style={styles.button} accessibilityRole="button" accessibilityState={{ expanded: showSource }}>
          <Text style={styles.buttonText}>Source</Text>
        </Pressable>
      </View>
      {showSource ? (
        <Text style={styles.source} selectable>
          {ui.source}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: spacing.md, gap: spacing.xs, backgroundColor: colors.surface },
  label: { color: colors.textFaint, fontSize: 11.5 },
  title: { color: colors.text, fontSize: 15, fontWeight: '600' },
  note: { color: colors.textDim, fontSize: 13 },
  error: { color: colors.danger, fontSize: 13 },
  buttons: { flexDirection: 'row', gap: spacing.sm, paddingTop: spacing.xs },
  button: { borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: spacing.md, paddingVertical: 6 },
  buttonText: { color: colors.text, fontSize: 13 },
  source: { color: colors.textDim, fontSize: 11.5, fontFamily: 'monospace', paddingTop: spacing.sm },
});
