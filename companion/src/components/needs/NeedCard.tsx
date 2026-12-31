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

/** `small`: each as wide as its word, at the right of the card. */
export function CardButtons({ buttons, what, compact, small }: { buttons: readonly NeedButton[]; what: string; compact?: boolean; small?: boolean }) {
  // In a sidebar the answer that goes on comes first, as on the desktop.
  const ordered = compact ? [...buttons].sort((a, b) => Number(!!b.primary) - Number(!!a.primary)) : buttons;
  return (
    <View style={[styles.buttons, small && styles.fixed]}>
      {ordered.map(({ label, primary, disabled, onPress }) => (
        <Pressable
          key={label}
          onPress={onPress}
          disabled={disabled}
          style={({ pressed }) => [styles.button, small ? styles.tight : styles.share, compact && styles.smallButton, primary && styles.primary, (pressed || disabled) && styles.off]}
          accessibilityRole="button"
          accessibilityLabel={`${label}: ${what}`}
          accessibilityState={{ disabled: !!disabled }}
        >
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
  /** Why the command is run, quieter than `detail`. */
  why?: string | undefined;
  /** A computer's, over its session: `why` beside small answers at the right. */
  inSession?: boolean;
  /** Over a session's chat: the way to its terminal, beside the answers or, on a phone, beside the title. */
  onTerminal?: (() => void) | undefined;
};

/** The reason on the left; at the right the terminal, then the answers. */
function Answers({ title, why, buttons, onTerminal }: Pick<NeedCardProps, 'title' | 'why' | 'buttons' | 'onTerminal'>) {
  return (
    <View style={styles.answers}>
      <Text style={styles.reason}>{why ?? ''}</Text>
      {onTerminal ? (
        <Pressable onPress={onTerminal} style={[styles.button, styles.tight, styles.link]} accessibilityRole="button">
          <Text style={styles.label}>{TERMINAL}</Text>
        </Pressable>
      ) : null}
      <CardButtons buttons={buttons} what={title} small />
    </View>
  );
}

export function NeedCard({ title, under, code, detail, why, buttons, locked, onOpen, compact, inSession, onTerminal }: NeedCardProps) {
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
        {onTerminal && !inSession ? (
          <Pressable onPress={onTerminal} hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }} accessibilityRole="button">
            <Text style={styles.headLink}>{TERMINAL}</Text>
          </Pressable>
        ) : null}
      </View>
      {code ? (
        <Text style={[styles.code, compact && styles.smallCode]} selectable>
          {code}
        </Text>
      ) : null}
      {detail ? <Text style={[styles.detail, compact && styles.smallUnder]}>{detail}</Text> : null}
      {why && !inSession ? <Text style={styles.under}>{why}</Text> : null}
      {locked && !(compact && !code) ? (
        <View style={styles.locked}>
          <Ionicons name="lock-closed-outline" size={compact ? 13 : 16} color={colors.textDim} />
          <Text style={[styles.detail, compact && styles.smallUnder]}>{locked}</Text>
        </View>
      ) : null}
      {locked || terminal || !buttons.length ? null : inSession ? <Answers title={title} why={why} buttons={buttons} onTerminal={onTerminal} /> : <CardButtons buttons={buttons} what={title} compact={compact} />}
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
  button: { minHeight: 44, paddingHorizontal: spacing.md, alignItems: 'center', justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  share: { flex: 1 },
  tight: { minHeight: 28, paddingHorizontal: 14 },
  fixed: { flexWrap: 'nowrap', gap: spacing.sm },
  answers: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: spacing.sm },
  reason: { flexGrow: 1, flexShrink: 1, minWidth: 160, color: colors.textDim, fontSize: 13 },
  link: { borderColor: 'transparent', backgroundColor: 'transparent' },
  headLink: { color: colors.accent, fontSize: 13, fontWeight: '600' },
  primary: { borderColor: chrome.button.background, backgroundColor: chrome.button.background },
  off: { opacity: 0.45 },
  label: { color: colors.text, fontSize: 15, fontWeight: '600' },
  primaryLabel: { color: chrome.button.text },
});
