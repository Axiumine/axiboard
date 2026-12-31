// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { StyleSheet, Text, View } from 'react-native';

import { useConnection } from '@/store/connection';
import { rowColors as colors } from '@/theme';
import { contextLevel, contextShare, contextShort, contextText, type ContextLevel } from '@axiboard/shared/context-usage-text';
import type { ContextUsage } from '@axiboard/shared/remote/dto';

const LEVEL_COLORS: Record<ContextLevel, string> = { ok: colors.textFaint, warn: colors.attention, full: colors.danger };

/** The context of a session, while the computer says it (Settings > Features there). */
export function useContextUsage(sessionId: string | undefined): ContextUsage | undefined {
  return useConnection((s) => (sessionId ? s.live[sessionId]?.context : undefined));
}

/**
 * The tokens in a session's context, as on the desktop: a thin bar and the
 * count when the size of the window is known, else the count alone. Nothing
 * without a value.
 */
export function ContextMeter({ usage }: { usage: ContextUsage | undefined }) {
  if (!usage) return null;
  const share = contextShare(usage);
  const color = LEVEL_COLORS[share === null ? 'ok' : contextLevel(share)];
  return (
    <View style={styles.meter} accessible accessibilityRole="image" accessibilityLabel={contextText(usage)}>
      {share === null ? null : (
        <View style={styles.track}>
          <View style={{ width: `${share}%`, height: '100%', backgroundColor: color }} />
        </View>
      )}
      <Text style={[styles.text, { color }]}>{contextShort(usage)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  meter: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  track: { width: 26, height: 3, borderRadius: 2, overflow: 'hidden', backgroundColor: colors.border },
  text: { fontSize: 11, fontVariant: ['tabular-nums'] },
});
