// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { CARD_PADDING, cardFit, FOOT, LOW_FOOT } from '@/overview/fit';
import { TROUBLE_ICON } from '@/overview/icons';
import { colors, spacing } from '@/theme';
import { actOf, opensOf, readOf, spaceOf, timeText, underOf, type CardDef } from '@axiboard/shared/overview/card';
import type { ReadyView, RowButton, Trouble, WidgetView } from '@axiboard/shared/overview/types';
import { Bars } from './bodies/Bars';
import { Figures } from './bodies/Figures';
import { Lines } from './bodies/Lines';
import { ActionButton, type RunAction } from './bodies/parts';
import { Rows } from './bodies/Rows';
import { Strip } from './bodies/Strip';
import { CardHead } from './CardHead';
import { CardText } from './CardText';
import { explain } from './explain';
import { Skeleton } from './Skeleton';

// A widget's card: its title, how many there are, the way to its tab, and what it shows in the state it is in
// (shared/src/overview/types.ts, WidgetView): being read, ready, empty, off, not connected, or failed.

type CardProps = {
  def: CardDef;
  view: WidgetView;
  /** Its height in rows. */
  h: number;
  /** In one column: as high as its content, `h` at most; but figures take all the lines they need. */
  grows: boolean;
  /** Of the whole card, in dp. */
  width: number;
  style?: StyleProp<ViewStyle>;
  now: number;
  /** Draws the body of kind `own` in the room there is. */
  own?: ((room: number, width: number) => ReactNode) | undefined;
  onHeight?: (height: number) => void;
  onAction: RunAction;
};

const Warning = () => <Ionicons name={TROUBLE_ICON} size={18} color={colors.attention} style={styles.warning} />;

const SAID_LINE = 20;
/** The lines `why` has room for, under a text of two lines at most. */
const whyLines = (room: number): number => Math.max(1, Math.floor((room - 2 * SAID_LINE) / cardFit.heights.why));

type MessageProps = Omit<Trouble, 'act'> & { act: RowButton | undefined; isTrouble: boolean; room: number; low: boolean; onAction: RunAction };

/** What stands in the place of the content: that there is none, or why. In a low card it is two lines, and the button is in the head. */
function Message({ text, why, act, isTrouble, room, low, onAction }: MessageProps) {
  const button = act && !low ? <ActionButton boxed text={act.label} action={act.action} confirm={act.confirm} onAction={onAction} /> : null;
  return (
    <View style={styles.message}>
      {isTrouble ? <Warning /> : null}
      <Pressable style={[styles.said, button && !why && styles.beside]} disabled={!why} onPress={() => explain({ text, ...(why && { why }) })} accessibilityLabel={[text, why].filter(Boolean).join('. ')}>
        <CardText style={[styles.saidText, isTrouble && styles.strong]} numberOfLines={low && why ? 1 : 2}>{text}</CardText>
        {why ? <CardText style={styles.why} numberOfLines={whyLines(room)}>{why}</CardText> : null}
      </Pressable>
      {button}
    </View>
  );
}

/** Under the content that is there: what could not be read, and why, in a line of its own where there is room; a tap says all of it. */
function TroubleLine({ trouble, saysWhy, onAction }: { trouble: Trouble; saysWhy: boolean; onAction: RunAction }) {
  const { text, why, act } = trouble;
  return (
    <View style={styles.trouble}>
      <View style={styles.troubleLine}>
        <Pressable style={styles.troubleText} disabled={!why} onPress={() => explain(trouble, onAction)} accessibilityRole={why ? 'button' : undefined} accessibilityLabel={[text, why].filter(Boolean).join('. ')}>
          <Warning />
          <CardText style={styles.troubleSaid} numberOfLines={1}>{text}</CardText>
        </Pressable>
        {act ? <ActionButton text={act.label} action={act.action} confirm={act.confirm} onAction={onAction} /> : null}
      </View>
      {why && saysWhy ? <CardText style={[styles.why, styles.whyUnder]} numberOfLines={1} aria-hidden>{why}</CardText> : null}
    </View>
  );
}

type ContentProps = Pick<CardProps, 'def' | 'own' | 'onAction'> & { view: ReadyView; room: number; width: number };

function Content({ def, view, room, width, own, onAction }: ContentProps) {
  const { body, isLeast = false } = view;
  const common = { height: room, title: def.title, opens: opensOf(def), onAction };
  switch (body.kind) {
    case 'rows': return <Rows body={body} total={view.total ?? body.rows.length} isLeast={isLeast} width={width} {...common} />;
    case 'figures': return <Figures figures={body.figures} width={width} {...common} />;
    case 'bars': return <Bars bars={body.bars} as={body.as} {...common} />;
    case 'strip': return <Strip cells={body.cells} rowsPerColumn={body.rowsPerColumn} caption={body.caption} height={room} width={width} onAction={onAction} />;
    case 'text': return <Lines lines={body.lines} height={room} />;
    case 'own': return own?.(room, width);
  }
}

type BodyProps = Pick<CardProps, 'def' | 'view' | 'own' | 'onAction'> & { room: number; width: number; low: boolean };

function CardBody({ def, view, room, width, low, own, onAction }: BodyProps) {
  if (view.state === 'loading') return <Skeleton shape={def.shape ?? 'rows'} room={room} />;
  const { ready } = readOf(view);
  if (!ready) return view.state === 'ready' ? null : <Message isTrouble={view.state === 'error'} room={room} low={low} onAction={onAction} {...view} act={view.act} />;
  const { height, note, trouble, saysWhy } = underOf(cardFit, view, room);
  return (
    <>
      <Content def={def} view={ready} room={room - height} width={width} own={own} onAction={onAction} />
      {note ? <CardText style={styles.note} numberOfLines={1}>{note}</CardText> : null}
      {trouble ? <TroubleLine trouble={trouble} saysWhy={saysWhy} onAction={onAction} /> : null}
    </>
  );
}

/** In the head of a card too low for a line of its own: the sign, which a tap explains, with the way to read again. */
function troubleInHead(view: WidgetView, room: number): Trouble | undefined {
  const { trouble } = readOf(view);
  return trouble && !underOf(cardFit, view, room).trouble ? trouble : undefined;
}

export function WidgetCard({ def, view, h, grows, width, style, now, own, onHeight, onAction }: CardProps) {
  const { room, layout, maxHeight } = spaceOf(cardFit, { view, h, grows });
  const isLine = layout === 'line' && view.state === 'empty';
  const isLow = layout === 'low';
  return (
    <View
      style={[styles.card, { width }, maxHeight !== undefined && { maxHeight }, style]}
      onLayout={onHeight ? (event) => onHeight(event.nativeEvent.layout.height) : undefined}
    >
      <CardHead
        title={def.title}
        count={isLine ? view.text : readOf(view).ready?.count ?? ''}
        isCountLast={isLine}
        time={timeText(view, now)}
        opens={opensOf(def)}
        act={isLine || isLow ? actOf(view) : undefined}
        trouble={isLine ? undefined : troubleInHead(view, room)}
        onAction={onAction}
      />
      {isLine ? null : (
        <View style={isLow ? styles.lowContent : styles.content}>
          <CardBody def={def} view={view} room={room} width={width - 2 * CARD_PADDING - 2} low={isLow} own={own} onAction={onAction} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { overflow: 'hidden', borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  content: { flexShrink: 1, flexGrow: 1, paddingHorizontal: CARD_PADDING, paddingBottom: FOOT },
  lowContent: { flexShrink: 1, flexGrow: 1, paddingHorizontal: CARD_PADDING, paddingBottom: LOW_FOOT },
  warning: { width: 20, textAlign: 'center' },
  message: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  said: { flex: 1, minHeight: 48, paddingTop: 1 },
  beside: { paddingTop: 0, justifyContent: 'center' },
  saidText: { color: colors.textDim, fontSize: 14, lineHeight: SAID_LINE },
  strong: { color: colors.text },
  why: { color: colors.textDim, fontSize: 13, lineHeight: cardFit.heights.why },
  whyUnder: { paddingLeft: 28, marginTop: -8 },
  trouble: { marginTop: 'auto' },
  troubleLine: { flexDirection: 'row', height: cardFit.heights.trouble, marginRight: -spacing.sm },
  troubleText: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  troubleSaid: { flex: 1, color: colors.text, fontSize: 13 },
  note: { height: cardFit.heights.line, color: colors.textDim, fontSize: 13, lineHeight: cardFit.heights.line },
});
