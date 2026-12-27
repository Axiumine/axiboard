// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAreaWidth } from '@/layout/size';
import { chrome, colors, spacing } from '@/theme';
import { tipLeft } from './bar-tip';
import { Hover } from './Hover';

const WIDTH = 440;

/**
 * The tooltip above the status bar: what a part of it says in full and, when it has a page, the button that opens the page in a
 * window of its own (`onOpenWindow`). It touches the bar (`bottom`), so the mouse goes from one onto the other.
 */
export function BarTip({ text, left, bottom, onEnter, onLeave, onOpenWindow }: { text: string; left: number; bottom: number; onEnter: () => void; onLeave: () => void; onOpenWindow?: () => void }) {
  const area = useAreaWidth();
  return (
    <Hover onEnter={onEnter} onLeave={onLeave} style={[styles.place, { left: tipLeft(left, WIDTH, area), bottom }]}>
      <View style={styles.tip} role="tooltip">
        <Text style={styles.text}>{text}</Text>
        {onOpenWindow ? (
          <Pressable onPress={onOpenWindow} style={({ pressed }) => [styles.button, pressed && styles.pressed]} accessibilityRole="button">
            <Ionicons name="open-outline" size={15} color={colors.text} />
            <Text style={styles.buttonText}>Open in its own window</Text>
          </Pressable>
        ) : null}
      </View>
    </Hover>
  );
}

const styles = StyleSheet.create({
  // The room under the tip is the tooltip's too: the mouse crosses it.
  place: { position: 'absolute', maxWidth: WIDTH, paddingBottom: 6 },
  tip: {
    alignItems: 'flex-start',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: chrome.pageTabs.background,
    boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
  },
  text: { color: colors.text, fontSize: 13, lineHeight: 19 },
  button: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, backgroundColor: colors.raised },
  buttonText: { color: colors.text, fontSize: 13 },
  pressed: { opacity: 0.6 },
});
