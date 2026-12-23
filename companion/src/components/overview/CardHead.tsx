// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, View } from 'react-native';

import { CARD_PADDING } from '@/overview/fit';
import { TROUBLE_ICON } from '@/overview/icons';
import { colors, spacing } from '@/theme';
import type { Action, RowButton, Trouble } from '@axiboard/shared/overview/types';
import { ActionButton, type RunAction } from './bodies/parts';
import { CardText } from './CardText';
import { explain } from './explain';
import { Later } from './Later';

type HeadProps = {
  title: string;
  count: string;
  /** The count is all that the card says: it stands at the end of the line. */
  isCountLast: boolean;
  time: string;
  opens: Action | null;
  /** What can be done where the content has no room for it. */
  act: RowButton | undefined;
  trouble: Trouble | undefined;
  onAction: RunAction;
};

/** “4 open · as of 14:05”: the time comes after a moment, as what is read again is mostly there before that. */
export function CardHead({ title, count, isCountLast, time, opens, act, trouble, onAction }: HeadProps) {
  return (
    <View style={styles.head}>
      <CardText style={styles.title} numberOfLines={1} accessibilityRole="header">{title}</CardText>
      <CardText style={[styles.count, isCountLast && styles.last]} numberOfLines={1}>
        {count}
        {time ? <Later><CardText>{count ? ' · ' : ''}{time}</CardText></Later> : null}
      </CardText>
      {trouble ? (
        <Pressable onPress={() => explain(trouble, onAction)} style={styles.sign} accessibilityRole="button" accessibilityLabel={[trouble.text, trouble.why].filter(Boolean).join('. ')}>
          <Ionicons name={TROUBLE_ICON} size={18} color={colors.attention} />
        </Pressable>
      ) : null}
      {act ? <ActionButton text={act.label} action={act.action} confirm={act.confirm} onAction={onAction} /> : null}
      {opens ? <ActionButton text="Open" label={`Open ${title}`} action={opens} onAction={onAction} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', height: 48, paddingLeft: CARD_PADDING, paddingRight: 4 },
  title: { flexShrink: 1, minWidth: 48, color: colors.text, fontSize: 15, fontWeight: '700' },
  count: { flex: 1, marginLeft: spacing.sm, color: colors.textDim, fontSize: 13, fontVariant: ['tabular-nums'] },
  last: { textAlign: 'right' },
  sign: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
});
