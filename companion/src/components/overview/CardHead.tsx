// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, View } from 'react-native';

import { CARD_PADDING, useCardScale, type CardScale } from '@/overview/fit';
import { TROUBLE_ICON } from '@/overview/icons';
import { colors, spacing } from '@/theme';
import type { Action, RowButton, Trouble } from '@axiboard/shared/overview/types';
import { ActionButton, BUTTON_AREA, type RunAction } from './bodies/parts';
import { CardText } from './CardText';
import { explain } from './explain';
import { Later } from './Later';
import { Whole } from './Whole';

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
  /** Of the whole card. */
  width: number;
  onAction: RunAction;
};

const END = 4;

/** The room at the end of the line: a button has its own around it, a text alone has only this. */
const endOf = ({ opens, act, trouble }: Pick<HeadProps, 'opens' | 'act' | 'trouble'>): number => (opens || act || trouble ? END : CARD_PADDING);

/** What is said beside the title: “4 open · as of 14:05”. */
const besideText = ({ count, time }: Pick<HeadProps, 'count' | 'time'>): string => [count, time].filter(Boolean).join(' · ');

/** Whether that has room there, whole. */
export function hasRoomBeside(head: Pick<HeadProps, 'title' | 'count' | 'time' | 'opens' | 'act' | 'trouble' | 'width'>, { widthOf }: CardScale): boolean {
  const buttons = [head.opens ? 'Open' : null, head.act?.label ?? null].filter((text) => text !== null);
  const taken = buttons.reduce((sum, text) => sum + Math.max(BUTTON_AREA, widthOf(text, 14) + 2 * spacing.sm), head.trouble ? BUTTON_AREA : 0);
  return widthOf(head.title, 15) + spacing.sm + widthOf(besideText(head), 13) <= head.width - CARD_PADDING - endOf(head) - taken;
}

/** “4 open · as of 14:05”: the time comes after a moment, as what is read again is mostly there before that. */
export function CardHead(props: HeadProps) {
  const { title, count, isCountLast, time, opens, act, trouble, onAction } = props;
  const scale = useCardScale();
  return (
    <View style={[styles.head, { paddingRight: endOf(props) }]}>
      <CardText style={styles.title} numberOfLines={1} accessibilityRole="header">
        {title}
      </CardText>
      <Whole title={title} text={besideText(props)} isCut={!hasRoomBeside(props, scale)} style={styles.beside}>
        <CardText style={[styles.count, isCountLast && styles.last]} numberOfLines={1}>
          {count}
          {time ? (
            <Later>
              <CardText>
                {count ? ' · ' : ''}
                {time}
              </CardText>
            </Later>
          ) : null}
        </CardText>
      </Whole>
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
  head: { flexDirection: 'row', alignItems: 'center', height: 48, paddingLeft: CARD_PADDING },
  title: { flexShrink: 1, minWidth: 48, color: colors.text, fontSize: 15, fontWeight: '700' },
  beside: { flex: 1, marginLeft: spacing.sm },
  count: { color: colors.textDim, fontSize: 13, fontVariant: ['tabular-nums'] },
  last: { textAlign: 'right' },
  sign: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
});
