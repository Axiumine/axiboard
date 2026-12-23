// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { SegmentedControl, type SessionsSegment } from '@/components/session/SessionHeader';
import { useAreaWidth } from '@/layout/size';
import { colors, spacing } from '@/theme';

/** Under this width the switch is icons alone, or the bar would have no room for the rest. */
const ROOM_FOR_LABELS = 600;

/**
 * The bar of a project's Sessions tab, the same place in its three views, as on
 * the desktop: Chat | Terminal | Cards first (no Chat for a plain terminal),
 * then what the view adds.
 */
export function SessionsSwitchBar({ value, plain, waiting = false, onChange, children }: {
  value: SessionsSegment;
  /** A plain terminal session has no chat. */
  plain: boolean;
  waiting?: boolean;
  onChange: (next: SessionsSegment) => void;
  children?: ReactNode;
}) {
  const width = useAreaWidth();
  return (
    <View style={styles.bar}>
      <SegmentedControl<SessionsSegment>
        tab={value}
        onChange={onChange}
        waiting={waiting}
        keys={plain ? ['terminal', 'cards'] : ['chat', 'terminal', 'cards']}
        compact
        iconsOnly={width < ROOM_FOR_LABELS}
      />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: 6,
    backgroundColor: colors.background, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border,
  },
});
