// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { useSettled } from '@/components/confirmations/use-settled';
import { CARD_PADDING, useCardScale, type CardScale } from '@/overview/fit';
import { colors, spacing } from '@/theme';
import { allOf, isTall, linesOf, percentOf, placeRows, roomIn, type RowsBody } from '@axiboard/shared/overview/content';
import type { Action, Row, RowButton } from '@axiboard/shared/overview/types';
import { CardText } from '../CardText';
import { wholeText } from '../explain';
import { Whole } from '../Whole';
import { Figures } from './Figures';
import { ActionArea, ActionButton, isSecondPress, Mark, More, TONES, useRunning, type RunAction } from './parts';
import { TodoField } from './TodoField';

// Rows: a figure, a text, what is good to know of it, and what can be done. The ones that fit, each of them whole.

/** One line; two of them with the buttons beside; or two with the buttons under them, where a narrow card has no room beside. */
type Shape = 'short' | 'tall' | 'stacked';

function shapeOf(row: Row, isNarrow: boolean): Shape {
  if (!isTall(row)) return 'short';
  return isNarrow && (row.buttons?.length ?? 0) > 1 ? 'stacked' : 'tall';
}

const heightOf = (shape: Shape, { fit, stacked }: CardScale): number => ({ short: fit.heights.row, tall: fit.heights.tall, stacked })[shape];

const Meta = ({ children }: { children: string | undefined }) =>
  children ? (
    <CardText style={styles.meta} numberOfLines={1}>
      {children}
    </CardText>
  ) : null;

/** A line break would hide what is after it, where there is one line. */
const oneLine = (text: string | undefined): string | undefined => text?.replaceAll('\n', ' ');

/** What does not fit is left out: the detail first, then the meta of a row with a state. A screen reader is told all of it. */
function ShortText({ row, width }: { row: Row; width: number }) {
  const { fit, detailFrom, tightTo } = useCardScale();
  const { text, detail, meta, tone = 'neutral', check, isHeading, buttons = [] } = row;
  // The tone of the mark says it too.
  const state = buttons.length > 1 && width <= tightTo ? undefined : row.state;
  return (
    <>
      <CardText style={[styles.text, check?.done && styles.done, isHeading && styles.strong]} numberOfLines={1}>
        {text}
      </CardText>
      {detail && width >= detailFrom ? (
        <CardText style={styles.detail} numberOfLines={1}>
          {oneLine(detail)}
        </CardText>
      ) : null}
      {state ? (
        <CardText style={[styles.state, { color: TONES[tone] }]} numberOfLines={1}>
          {state}
        </CardText>
      ) : null}
      {row.state && fit.isNarrow(width) ? null : <Meta>{meta}</Meta>}
    </>
  );
}

function TallText({ row: { text, detail, state, meta, tone = 'neutral' }, lines }: { row: Row; lines: number }) {
  return (
    <>
      <View style={styles.words}>
        <View style={styles.first}>
          <CardText style={styles.name} numberOfLines={1}>
            {text}
          </CardText>
          <Meta>{meta}</Meta>
        </View>
        <CardText style={styles.under} numberOfLines={lines}>
          {lines > 1 ? detail : oneLine(detail)}
        </CardText>
      </View>
      {state ? (
        <CardText style={[styles.state, { color: TONES[tone] }]} numberOfLines={1}>
          {state}
        </CardText>
      ) : null}
    </>
  );
}

/** The box takes its new state at once and keeps it while the change is made, whatever comes meanwhile; it goes back when it was not made. */
function Tick({ row, check, title, onAction }: { row: Row; check: NonNullable<Row['check']>; title: string; onAction: RunAction }) {
  const [isRunning, run] = useRunning();
  const [wanted, setWanted] = useState<boolean | null>(null);
  const isDone = wanted ?? check.done;
  const press = () => {
    if (isSecondPress()) return;
    run(async () => {
      setWanted(!check.done);
      await onAction(check.action, {});
      setWanted(null);
    });
  };
  return (
    <Pressable onPress={press} {...(row.open ? null : wholeText(title, allOf(row)))} style={({ pressed }) => [styles.tick, pressed && styles.pressed]} accessibilityRole="checkbox" accessibilityLabel={row.open ? row.text : allOf(row)} aria-checked={isDone} aria-busy={isRunning}>
      <Ionicons name={isDone ? 'checkbox' : 'square-outline'} size={22} color={isDone ? colors.accent : colors.textDim} style={isRunning && styles.faded} />
      {isRunning ? <ActivityIndicator size="small" color={colors.accent} style={styles.ring} /> : null}
    </Pressable>
  );
}

type MainProps = { row: Row; shape: Shape; /** How many its detail may take, when the row is tall. */ lines: number; width: number; /** The widget's. */ title: string; onAction: RunAction };

function Main({ row, shape, lines, width, title, onAction }: MainProps) {
  const isAtTop = shape !== 'short' && lines > 1;
  const parts = (
    <>
      {row.check ? null : (
        <View style={isAtTop && styles.atTop}>
          <Mark icon={row.icon} tone={row.tone} />
        </View>
      )}
      {shape === 'short' ? <ShortText row={row} width={width} /> : <TallText row={row} lines={lines} />}
    </>
  );
  // A text that takes fewer lines than it may stands in the middle of its row, and the mark with it.
  const inside = isAtTop ? <View style={styles.together}>{parts}</View> : parts;
  // What a row leaves out counts as cut.
  if (row.open)
    return (
      <ActionArea action={row.open} label={allOf(row)} style={styles.main} longPress={wholeText(title, allOf(row))} onAction={onAction}>
        {inside}
      </ActionArea>
    );
  // The box of a row that has one says all of it already.
  return (
    <Whole isCut title={title} text={allOf(row)} isHidden={!!row.check} style={styles.main}>
      {inside}
    </Whole>
  );
}

type ButtonsProps = { row: Row; buttons: readonly RowButton[]; shape: Shape; held: boolean; onAction: RunAction };

const Buttons = ({ row, buttons, shape, held, onAction }: ButtonsProps) =>
  buttons.map(({ label, action, confirm }) => <ActionButton key={label} text={label} label={`${label}: ${row.text}`} action={action} confirm={confirm} boxed={shape !== 'short'} held={held && (action.op === 'answer-confirmation' || action.op === 'answer-permission')} onAction={onAction} />);

function RowLine({ row, shape, lines, width, title, held, onAction }: MainProps & { held: boolean }) {
  const scale = useCardScale();
  const main = <Main row={row} shape={shape} lines={lines} width={width} title={title} onAction={onAction} />;
  /** Of the lines of its detail after the first. */
  const more = (lines - 1) * scale.fit.heights.under;
  const buttons = row.buttons ? <Buttons row={row} buttons={row.buttons} shape={shape} held={held} onAction={onAction} /> : null;
  const indent = row.indent ? { paddingLeft: row.indent * 16 } : null;
  if (shape === 'stacked') {
    return (
      <View style={[{ height: scale.stacked + more }, indent]}>
        <View style={[styles.over, { height: scale.stackedText + more }]}>{main}</View>
        <View style={styles.buttons}>{buttons}</View>
      </View>
    );
  }
  return (
    <View style={[styles.row, more ? { minHeight: heightOf(shape, scale) } : { height: heightOf(shape, scale) }, indent, shape === 'tall' ? styles.apart : !!row.buttons && styles.toEdge]}>
      {row.check ? <Tick row={row} check={row.check} title={title} onAction={onAction} /> : null}
      {main}
      {buttons}
      {row.share === undefined ? null : (
        <View style={styles.track}>
          <View style={[styles.share, { width: percentOf(row.share) }]} />
        </View>
      )}
    </View>
  );
}

type RowsProps = { body: RowsBody; height: number; width: number; title: string; total: number; isLeast: boolean; opens: Action | null; onAction: RunAction };

export function Rows({ body, height, width, title, total, isLeast, opens, onAction }: RowsProps) {
  const scale = useCardScale();
  const { fit } = scale;
  const { rows, heading, figures } = body;
  const isNarrow = fit.isNarrow(width);
  const { room, parts, none } = roomIn(fit, body, height);
  const figuresHeight = Math.min(height, fit.heights.figures);
  const { from, count, more, allShort, lines } = placeRows(fit, rows, { room, total, heightOf: (row) => heightOf(shapeOf(row, isNarrow), scale) });
  const shown = rows.slice(from, from + count);
  // An answer given to a question that has just come under the finger may be meant for another.
  const settled = useSettled(shown.map(({ key }) => key).join());
  return (
    <>
      {figures && parts.includes('figures') ? (
        <View style={{ height: figuresHeight }}>
          <Figures figures={figures} height={figuresHeight} width={width} title={title} opens={opens} onAction={onAction} />
        </View>
      ) : null}
      {heading && parts.includes('line') ? (
        <Whole title={title} text={heading} isCut={scale.widthOf(heading, 15) > width} isHeading style={{ height: fit.heights.line }}>
          <CardText style={[styles.heading, { height: fit.heights.line }]} numberOfLines={1}>
            {heading}
          </CardText>
        </Whole>
      ) : null}
      {shown.map((row) => (
        <RowLine key={row.key} row={row} shape={allShort ? 'short' : shapeOf(row, isNarrow)} lines={linesOf(row, lines)} width={width} title={title} held={!settled} onAction={onAction} />
      ))}
      {none ? <CardText style={styles.none}>{none}</CardText> : null}
      <More more={more} shown={count} isLeast={isLeast} title={title} opens={opens} onAction={onAction} />
      {parts.includes('field') ? (
        <View style={styles.bottom}>
          <TodoField onAction={onAction} />
        </View>
      ) : null}
    </>
  );
}

const MARK_AND_GAP = 20 + spacing.sm;

const styles = StyleSheet.create({
  heading: { color: colors.text, fontSize: 15, lineHeight: 22, fontWeight: '600' },
  none: { color: colors.textDim, fontSize: 15, lineHeight: 20 },
  bottom: { marginTop: 'auto' },
  row: { flexDirection: 'row', alignItems: 'center' },
  apart: { gap: spacing.sm },
  // How much of a whole the row tells, under its text.
  track: { position: 'absolute', left: MARK_AND_GAP, right: 0, bottom: 6, height: 3, borderRadius: 3, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.08)' },
  share: { height: '100%', borderRadius: 3, backgroundColor: colors.accent },
  // The words of a link end where the card's title row does.
  toEdge: { marginRight: -spacing.sm },
  over: { flexDirection: 'row' },
  buttons: { flexDirection: 'row', height: 48, gap: spacing.sm, paddingLeft: MARK_AND_GAP },
  main: { flex: 1, alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: 6 },
  words: { flex: 1 },
  // Beside the first line of a text of several.
  atTop: { alignSelf: 'flex-start', paddingTop: 2 },
  together: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  first: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  name: { flexShrink: 1, color: colors.text, fontSize: 15, lineHeight: 21, fontWeight: '600' },
  under: { color: colors.textDim, fontSize: 13, lineHeight: 18 },
  text: { flex: 1, color: colors.text, fontSize: 15 },
  done: { color: colors.textDim, textDecorationLine: 'line-through' },
  strong: { fontWeight: '600' },
  detail: { flexShrink: 1, maxWidth: '40%', color: colors.textDim, fontSize: 13 },
  // With a large text the two leave room for the words before them.
  state: { flexShrink: 0, maxWidth: '55%', fontSize: 13, fontWeight: '600' },
  meta: { flexShrink: 0, maxWidth: '55%', color: colors.textDim, fontSize: 13, fontVariant: ['tabular-nums'] },
  // 48 wide with the padding of the card on its left.
  tick: { width: 48, height: 48, marginLeft: -CARD_PADDING, paddingLeft: CARD_PADDING, justifyContent: 'center' },
  ring: { position: 'absolute', left: CARD_PADDING + 1, top: 14 },
  pressed: { opacity: 0.6 },
  faded: { opacity: 0.25 },
});
