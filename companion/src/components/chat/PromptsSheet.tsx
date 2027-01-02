// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useMemo } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { Sheet } from '@/components/Sheet';
import { colors, spacing } from '@/theme';
import { timeLabel } from '@axiboard/shared/chat/chat-groups';
import type { Prompt } from '@axiboard/shared/chat/prompts';
import { earlierChoices, earlierLabel } from '@axiboard/shared/earlier-messages';

export type Earlier = {
  /** How many messages come before the oldest one loaded. */
  earlier: number;
  loadingEarlier: boolean;
  onLoadEarlier?: (count: number) => void;
};

/** What the list may miss, and the ways to load it: the first choice, 10, and the most one call may ask for. */
function Missing({ earlier, loadingEarlier, onLoadEarlier }: Earlier) {
  const choices = useMemo(() => earlierChoices(earlier), [earlier]);
  const options = choices.length > 1 ? [...choices.slice(0, 1), ...choices.slice(-1)] : choices;
  return (
    <View style={styles.missing}>
      <Text style={styles.note}>This list is not complete: older prompts may be in messages not loaded yet.</Text>
      {loadingEarlier ? (
        <View style={styles.loading} accessible accessibilityLiveRegion="polite" accessibilityLabel="Loading earlier messages">
          <ActivityIndicator size="small" color={colors.accent} />
          <Text style={styles.note}>Loading earlier messages…</Text>
        </View>
      ) : onLoadEarlier ? (
        <View style={styles.buttons}>
          {options.map((count) => (
            <Pressable key={count} onPress={() => onLoadEarlier(count)} style={({ pressed }) => [styles.button, pressed && styles.pressed]} accessibilityRole="button">
              <Text style={styles.buttonText}>{earlierLabel(count)}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/**
 * The user's own requests in the messages loaded, oldest first as they are read, open on the newest; a tap goes to
 * one. While older messages are left it says that the list is not complete, with the ways to load them.
 */
export function PromptsSheet({ prompts, now, onPick, onClose, ...earlier }: Earlier & { prompts: readonly Prompt[]; now: number; onPick: (id: string) => void; onClose: () => void }) {
  return (
    <Sheet visible title="Prompts" onClose={onClose} fromEnd>
      {earlier.earlier > 0 ? <Missing {...earlier} /> : null}
      {prompts.map(({ id, label, time }) => (
        <Pressable
          key={id}
          onPress={() => {
            onClose();
            onPick(id);
          }}
          style={({ pressed }) => [styles.prompt, pressed && styles.pressed]}
          accessibilityRole="button"
        >
          <Text style={styles.label} numberOfLines={2}>
            {label}
          </Text>
          {time === undefined ? null : <Text style={styles.time}>{timeLabel(time, now)}</Text>}
        </Pressable>
      ))}
      {prompts.length ? null : <Text style={styles.none}>No prompts in the messages loaded.</Text>}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  missing: { paddingHorizontal: spacing.xl, paddingVertical: spacing.md, gap: spacing.sm },
  note: { color: colors.textDim, fontSize: 13, lineHeight: 18 },
  loading: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  button: { minHeight: 44, justifyContent: 'center', borderRadius: 10, paddingHorizontal: spacing.md, backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  buttonText: { color: colors.text, fontSize: 15 },
  prompt: { minHeight: 44, paddingHorizontal: spacing.xl, paddingVertical: 10, gap: 2, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  pressed: { backgroundColor: colors.surface },
  label: { color: colors.text, fontSize: 15, lineHeight: 20 },
  time: { color: colors.textFaint, fontSize: 12 },
  none: { color: colors.textDim, fontSize: 15, textAlign: 'center', padding: spacing.xl },
});
