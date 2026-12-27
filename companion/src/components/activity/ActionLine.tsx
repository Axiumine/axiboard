// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { actionRow } from '@/activity/model';
import { ON_COMPUTER } from '@/shell/words';
import { colors, spacing } from '@/theme';
import type { ActivityAction } from '@axiboard/shared/activity-types';

/**
 * One action: the hour (the day too in a search, which crosses sessions), how it ended (✓ ✗ ⊘ …), the tool and what it was aimed at,
 * how long it took, and the subagent that did it. `where` is a line under it (the session, in a search); a tap goes there.
 */
export function ActionLine({ action, withDay, where, onPress }: { action: ActivityAction; withDay?: boolean; where?: string; onPress?: () => void }) {
  const row = actionRow(action);
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [styles.line, pressed && styles.pressed]} accessibilityLabel={row.label} accessibilityRole={onPress ? 'button' : undefined}>
      <Text style={[styles.glyph, row.state === 'error' && styles.glyphError, row.state === 'ok' && styles.glyphOk]}>{row.glyph}</Text>
      <View style={styles.body}>
        <View style={styles.head}>
          <Text style={styles.tool} numberOfLines={1}>
            {row.tool}
          </Text>
          {row.agent ? (
            <Text style={styles.agent} numberOfLines={1}>
              {row.agent}
            </Text>
          ) : null}
        </View>
        {row.target ? (
          <Text style={styles.target} numberOfLines={2}>
            {row.target}
          </Text>
        ) : null}
        <Text style={styles.when}>
          {[withDay ? row.day : '', row.hour, row.duration].filter(Boolean).join(' · ')}
          {where ? ` · ${where}` : ''}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, paddingVertical: spacing.sm, minHeight: ON_COMPUTER ? 40 : 48 },
  pressed: { opacity: 0.6 },
  glyph: { width: 18, textAlign: 'center', color: colors.textFaint, fontSize: 15, fontWeight: '700', marginTop: 1 },
  glyphOk: { color: colors.running },
  glyphError: { color: colors.danger },
  body: { flex: 1, gap: 2 },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  tool: { flexShrink: 1, color: colors.text, fontSize: 14, fontWeight: '600' },
  agent: { flexShrink: 1, color: colors.accent, fontSize: 11, backgroundColor: 'rgba(122,132,255,0.16)', borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1, overflow: 'hidden' },
  target: { color: colors.textDim, fontFamily: 'Menlo', fontSize: 12.5 },
  when: { color: colors.textFaint, fontSize: 12 },
});
