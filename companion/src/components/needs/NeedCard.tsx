// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One thing that waits: who and what, all that is asked, and its answer.
import Ionicons from '@expo/vector-icons/Ionicons';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { ON_COMPUTER } from '@/shell/words';
import { chrome, colors, spacing } from '@/theme';

const mono = Platform.select({ ios: 'Menlo', default: 'monospace' });

/** The button of what is answered in the session's terminal alone. */
export const TERMINAL = 'Open terminal';

export type NeedButton = { label: string; primary?: boolean; disabled?: boolean; onPress: () => void };

export function CardButtons({ buttons, what, compact }: { buttons: readonly NeedButton[]; what: string; compact?: boolean }) {
  // In a sidebar the answer that goes on comes first, as on the desktop.
  const ordered = compact ? [...buttons].sort((a, b) => Number(!!b.primary) - Number(!!a.primary)) : buttons;
  return (
    <View style={styles.buttons}>
      {ordered.map(({ label, primary, disabled, onPress }) => (
        <Pressable key={label} onPress={onPress} disabled={disabled} style={({ pressed }) => [styles.button, compact && styles.smallButton, primary && styles.primary, (pressed || disabled) && styles.off]} accessibilityRole="button" accessibilityLabel={`${label}: ${what}`} accessibilityState={{ disabled: !!disabled }}>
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
  compact?: boolean;
};

export function NeedCard({ title, under, code, detail, buttons, locked, onOpen, compact }: NeedCardProps) {
  // In a sidebar, what only the terminal can answer is one button beside its name.
  const terminal = compact ? buttons.find((button) => button.label === TERMINAL) : undefined;
  return (
    <View style={[styles.card, compact && styles.smallCard]}>
      <View style={styles.head}>
        <Pressable onPress={onOpen} disabled={!onOpen} style={styles.open} accessibilityRole={onOpen ? 'button' : undefined}>
          <Ionicons name="radio-button-on" size={compact ? 13 : 17} color={colors.attention} style={styles.mark} />
          <View style={styles.titles}>
            <Text style={[styles.title, compact && styles.smallTitle]}>{title}</Text>
            {under ? <Text style={[styles.under, compact && styles.smallUnder]}>{under}</Text> : null}
          </View>
        </Pressable>
        {terminal && !locked ? (
          <Pressable onPress={terminal.onPress} style={({ pressed }) => [styles.terminal, pressed && styles.off]} accessibilityRole="button" accessibilityLabel={`${TERMINAL}: ${title}`}>
            <Ionicons name="terminal-outline" size={16} color={colors.text} />
          </Pressable>
        ) : null}
      </View>
      {code ? (
        <Text style={[styles.code, compact && styles.smallCode]} selectable>
          {code}
        </Text>
      ) : null}
      {detail ? <Text style={[styles.detail, compact && styles.smallUnder]}>{detail}</Text> : null}
      {locked && !(compact && !code) ? (
        <View style={styles.locked}>
          <Ionicons name="lock-closed-outline" size={compact ? 13 : 16} color={colors.textDim} />
          <Text style={[styles.detail, compact && styles.smallUnder]}>{locked}</Text>
        </View>
      ) : null}
      {locked || terminal || !buttons.length ? null : <CardButtons buttons={buttons} what={title} compact={compact} />}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 10, padding: spacing.lg, gap: spacing.md, backgroundColor: 'rgba(224,160,80,0.12)' },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  open: { flex: 1, minWidth: 0, flexDirection: 'row', gap: spacing.sm },
  terminal: { width: ON_COMPUTER ? 30 : 44, height: ON_COMPUTER ? 30 : 44, alignItems: 'center', justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: colors.border },
  smallCard: { padding: spacing.sm, gap: spacing.sm },
  smallTitle: { fontSize: 13 },
  smallUnder: { fontSize: 12, lineHeight: 17 },
  smallCode: { fontSize: 12, lineHeight: 17, padding: spacing.sm },
  smallButton: { minHeight: ON_COMPUTER ? 30 : 44 },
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
