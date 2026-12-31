// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One thing that waits: who and what, all that is asked, and its answer.
import Ionicons from '@expo/vector-icons/Ionicons';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { chrome, colors, spacing } from '@/theme';

const mono = Platform.select({ ios: 'Menlo', default: 'monospace' });

export type NeedButton = { label: string; primary?: boolean; disabled?: boolean; onPress: () => void };

export function CardButtons({ buttons, what }: { buttons: readonly NeedButton[]; what: string }) {
  return (
    <View style={styles.buttons}>
      {buttons.map(({ label, primary, disabled, onPress }) => (
        <Pressable key={label} onPress={onPress} disabled={disabled} style={({ pressed }) => [styles.button, primary && styles.primary, (pressed || disabled) && styles.off]} accessibilityRole="button" accessibilityLabel={`${label}: ${what}`} accessibilityState={{ disabled: !!disabled }}>
          <Text style={[styles.label, primary && styles.primaryLabel]}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export type NeedCardProps = {
  title: string;
  /** The project and what is asked. */
  under?: string;
  /** A command or a path, shown whole. */
  code?: string | undefined;
  /** A question or what else is known of it. */
  detail?: string | undefined;
  buttons: readonly NeedButton[];
  /** Why nothing can be answered now. */
  locked?: string | undefined;
  onOpen?: (() => void) | undefined;
};

export function NeedCard({ title, under, code, detail, buttons, locked, onOpen }: NeedCardProps) {
  return (
    <View style={styles.card}>
      <Pressable onPress={onOpen} disabled={!onOpen} style={styles.head} accessibilityRole={onOpen ? 'button' : undefined}>
        <Ionicons name="radio-button-on" size={17} color={colors.attention} style={styles.mark} />
        <View style={styles.titles}>
          <Text style={styles.title}>{title}</Text>
          {under ? <Text style={styles.under}>{under}</Text> : null}
        </View>
      </Pressable>
      {code ? (
        <Text style={styles.code} selectable>
          {code}
        </Text>
      ) : null}
      {detail ? <Text style={styles.detail}>{detail}</Text> : null}
      {locked ? (
        <View style={styles.locked}>
          <Ionicons name="lock-closed-outline" size={16} color={colors.textDim} />
          <Text style={styles.detail}>{locked}</Text>
        </View>
      ) : (
        <CardButtons buttons={buttons} what={title} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 10, padding: spacing.lg, gap: spacing.md, backgroundColor: 'rgba(224,160,80,0.12)' },
  head: { flexDirection: 'row', gap: spacing.sm },
  mark: { marginTop: 2 },
  titles: { flex: 1, minWidth: 0, gap: 2 },
  title: { color: colors.text, fontSize: 17, fontWeight: '600' },
  under: { color: colors.textDim, fontSize: 13 },
  code: { color: colors.text, fontFamily: mono, fontSize: 13, lineHeight: 19, padding: spacing.md, borderRadius: 6, backgroundColor: colors.background },
  detail: { flexShrink: 1, color: colors.text, fontSize: 15, lineHeight: 21 },
  locked: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  button: { flex: 1, minHeight: 44, paddingHorizontal: spacing.md, alignItems: 'center', justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  primary: { borderColor: chrome.button.background, backgroundColor: chrome.button.background },
  off: { opacity: 0.45 },
  label: { color: colors.text, fontSize: 15, fontWeight: '600' },
  primaryLabel: { color: chrome.button.text },
});
