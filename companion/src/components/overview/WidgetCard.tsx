// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { CARD_PADDING, FOOT, HEIGHTS, LOW_FOOT, useCardScale, type CardScale } from '@/overview/fit';
import { TROUBLE_ICON } from '@/overview/icons';
import { colors, spacing } from '@/theme';
import { actOf, opensOf, readOf, spaceOf, timeText, underOf, type CardDef, type Room } from '@axiboard/shared/overview/card';
import type { ReadyView, RowButton, Trouble, WidgetView } from '@axiboard/shared/overview/types';
import { Bars } from './bodies/Bars';
import { Figures } from './bodies/Figures';
import { Lines } from './bodies/Lines';
import { ActionButton, BOX_PADDING, BUTTON_AREA, type RunAction } from './bodies/parts';
import { Rows } from './bodies/Rows';
import { Strip } from './bodies/Strip';
import { CardHead, hasRoomBeside } from './CardHead';
import { CardText } from './CardText';
import { explain } from './explain';
import { Skeleton } from './Skeleton';
import { Whole } from './Whole';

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

const SIGN = 20;
const Warning = () => <Ionicons name={TROUBLE_ICON} size={18} color={colors.attention} style={styles.warning} />;

type SaidProps = {
  /** The widget's. */
  title: string;
  trouble: Trouble;
  /** The whole text may have no room. */
  isLong: boolean;
  style: StyleProp<ViewStyle>;
  /** When it is given, what can be done comes with the reason too. */
  onAction?: RunAction;
  children: ReactNode;
};

/** What a card says in words: a tap tells why, and where there is no more to tell it is only read. */
function Said({ title, trouble, isLong, style, onAction, children }: SaidProps) {
  const { text, why } = trouble;
  if (why)
    return (
      <Pressable style={style} onPress={() => explain(trouble, onAction)} accessibilityRole="button" accessibilityLabel={`${text}. ${why}`}>
        {children}
      </Pressable>
    );
  return (
    <Whole title={title} text={text} isCut={isLong} style={style}>
      {children}
    </Whole>
  );
}

const SAID_LINE = 20;
/** How much of two lines a text surely has: each ends before a word that has no room. */
const TWO_LINES = 1.7;

type MessageProps = Pick<SaidProps, 'title'> & Omit<Trouble, 'act'> & { act: RowButton | undefined; isTrouble: boolean; room: number; width: number; low: boolean; onAction: RunAction };

/** Where the parts of a message go: the button stands under a text that has no room beside it, where the card is high enough. */
function placeMessage({ text, why, act, isTrouble, room, width, low }: MessageProps, { fit, line, widthOf }: CardScale) {
  const two = 2 * line(SAID_LINE);
  const whole = width - (isTrouble ? SIGN + spacing.sm : 0);
  const beside = act && !low ? whole - spacing.sm - 2 * BOX_PADDING - widthOf(act.label, 14) : whole;
  const isLongIn = (each: number): boolean => widthOf(text, 14) > TWO_LINES * each;
  const isUnder = beside < whole && isLongIn(beside) && room >= two + (why ? fit.heights.why : 0) + BUTTON_AREA;
  return {
    isUnder,
    isLong: isLongIn(isUnder ? whole : beside),
    /** The lines `why` has room for, under a text of two lines at most. */
    whyLines: Math.max(1, Math.floor((room - two - (isUnder ? BUTTON_AREA : 0)) / fit.heights.why)),
  };
}

/** What stands in the place of the content: that there is none, or why. In a low card it is two lines, and the button is in the head. */
function Message(props: MessageProps) {
  const { title, text, why, act, isTrouble, low, onAction } = props;
  const scale = useCardScale();
  const { isUnder, isLong, whyLines } = placeMessage(props, scale);
  const button = act && !low ? <ActionButton boxed text={act.label} action={act.action} confirm={act.confirm} onAction={onAction} /> : null;
  return (
    <>
      <View style={styles.message}>
        {isTrouble ? (
          <View style={[styles.sign, { height: scale.line(SAID_LINE) }]}>
            <Warning />
          </View>
        ) : null}
        <Said title={title} trouble={{ text, ...(why && { why }) }} isLong={isLong} style={[styles.said, button && !why && styles.beside]}>
          <CardText style={[styles.saidText, isTrouble && styles.strong]} numberOfLines={low && why ? 1 : 2}>
            {text}
          </CardText>
          {why ? (
            <CardText style={styles.why} numberOfLines={whyLines}>
              {why}
            </CardText>
          ) : null}
        </Said>
        {isUnder ? null : button}
      </View>
      {isUnder ? <View style={[styles.under, isTrouble && styles.afterSign]}>{button}</View> : null}
    </>
  );
}

type TroubleLineProps = Pick<SaidProps, 'title' | 'trouble'> & { saysWhy: boolean; width: number; onAction: RunAction };

/** Under the content that is there: what could not be read, and why, in a line of its own where there is room; a tap says all of it. */
function TroubleLine({ title, trouble, saysWhy, width, onAction }: TroubleLineProps) {
  const { widthOf } = useCardScale();
  const { text, why, act } = trouble;
  const room = width - SIGN - spacing.sm - (act ? widthOf(act.label, 14) + spacing.sm : 0);
  return (
    <View style={styles.trouble}>
      <View style={styles.troubleLine}>
        <Said title={title} trouble={trouble} isLong={widthOf(text, 13) > room} style={styles.troubleText} onAction={onAction}>
          <Warning />
          <CardText style={styles.troubleSaid} numberOfLines={1}>
            {text}
          </CardText>
        </Said>
        {act ? <ActionButton text={act.label} action={act.action} confirm={act.confirm} onAction={onAction} /> : null}
      </View>
      {why && saysWhy ? (
        <CardText style={[styles.why, styles.whyUnder]} numberOfLines={1} aria-hidden>
          {why}
        </CardText>
      ) : null}
    </View>
  );
}

type ContentProps = Pick<CardProps, 'def' | 'own' | 'onAction'> & { view: ReadyView; room: number; width: number };

function Content({ def, view, room, width, own, onAction }: ContentProps) {
  const { body, isLeast = false } = view;
  const common = { height: room, title: def.title, opens: opensOf(def, view), onAction };
  switch (body.kind) {
    case 'rows':
      return <Rows body={body} total={view.total ?? body.rows.length} isLeast={isLeast} width={width} {...common} />;
    case 'figures':
      return <Figures figures={body.figures} width={width} {...common} />;
    case 'bars':
      return <Bars bars={body.bars} as={body.as} series={body.series} width={width} {...common} />;
    case 'strip':
      return <Strip cells={body.cells} rowsPerColumn={body.rowsPerColumn} caption={body.caption} title={def.title} height={room} width={width} onAction={onAction} />;
    case 'text':
      return <Lines lines={body.lines} title={def.title} height={room} width={width} />;
    case 'own':
      return own?.(room, width);
  }
}

type BodyProps = Pick<CardProps, 'def' | 'view' | 'grows' | 'own' | 'onAction'> & { room: number; width: number; low: boolean };

function CardBody({ def, view, room, width, low, grows, own, onAction }: BodyProps) {
  const { fit, widthOf } = useCardScale();
  if (view.state === 'loading') return <Skeleton shape={def.shape} room={room} />;
  const { ready } = readOf(view);
  if (!ready) return view.state === 'ready' ? null : <Message title={def.title} isTrouble={view.state === 'error'} room={room} width={width} low={low} onAction={onAction} {...view} act={view.act} />;
  const { height, note, trouble, saysWhy } = underOf(fit, view, { room, grows });
  return (
    <>
      <Content def={def} view={ready} room={room - height} width={width} own={own} onAction={onAction} />
      {note ? (
        <Whole title={def.title} text={note} isCut={widthOf(note, 13) > width} style={{ height: fit.heights.line }}>
          <CardText style={[styles.note, { height: fit.heights.line }]} numberOfLines={1}>
            {note}
          </CardText>
        </Whole>
      ) : null}
      {trouble ? <TroubleLine title={def.title} trouble={trouble} saysWhy={saysWhy} width={width} onAction={onAction} /> : null}
    </>
  );
}

/** In the head of a card too low for a line of its own: the sign, which a tap explains, with the way to read again. */
function troubleInHead(fit: CardScale['fit'], view: WidgetView, room: Room): Trouble | undefined {
  const { trouble } = readOf(view);
  return trouble && !underOf(fit, view, room).trouble ? trouble : undefined;
}

export function WidgetCard({ def, view, h, grows, width, style, now, own, onHeight, onAction }: CardProps) {
  const scale = useCardScale();
  const { fit } = scale;
  const { room, layout, maxHeight } = spaceOf(fit, { view, h, grows });
  const head = { title: def.title, time: timeText(view, now), opens: opensOf(def, view), width };
  // With a large text it may have no room there, and it goes under the title.
  const isLine = layout === 'line' && view.state === 'empty' && hasRoomBeside({ ...head, count: view.text, act: view.act, trouble: undefined }, scale);
  const isLow = layout === 'low';
  return (
    <View style={[styles.card, { width }, maxHeight !== undefined && { maxHeight }, style]} onLayout={onHeight ? (event) => onHeight(event.nativeEvent.layout.height) : undefined}>
      <CardHead {...head} count={isLine ? view.text : (readOf(view).ready?.count ?? '')} isCountLast={isLine} act={isLine || isLow ? actOf(view) : undefined} trouble={isLine ? undefined : troubleInHead(fit, view, { room, grows })} onAction={onAction} />
      {isLine ? null : (
        <View style={isLow ? styles.lowContent : styles.content}>
          <CardBody def={def} view={view} room={room} width={width - 2 * CARD_PADDING - 2} low={isLow} grows={grows} own={own} onAction={onAction} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { overflow: 'hidden', borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  content: { flexShrink: 1, flexGrow: 1, paddingHorizontal: CARD_PADDING, paddingBottom: FOOT },
  lowContent: { flexShrink: 1, flexGrow: 1, paddingHorizontal: CARD_PADDING, paddingBottom: LOW_FOOT },
  warning: { width: SIGN, textAlign: 'center' },
  message: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  sign: { justifyContent: 'center' },
  said: { flex: 1, minHeight: 48, paddingTop: 1 },
  beside: { paddingTop: 0, justifyContent: 'center' },
  under: { flexDirection: 'row' },
  afterSign: { paddingLeft: SIGN + spacing.sm },
  saidText: { color: colors.textDim, fontSize: 15, lineHeight: SAID_LINE },
  strong: { color: colors.text },
  why: { color: colors.textDim, fontSize: 13, lineHeight: HEIGHTS.why },
  whyUnder: { paddingLeft: SIGN + spacing.sm, marginTop: -8 },
  trouble: { marginTop: 'auto' },
  troubleLine: { flexDirection: 'row', height: HEIGHTS.trouble, marginRight: -spacing.sm },
  troubleText: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  troubleSaid: { flex: 1, color: colors.text, fontSize: 13 },
  note: { color: colors.textDim, fontSize: 13, lineHeight: HEIGHTS.line },
});
