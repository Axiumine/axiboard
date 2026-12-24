// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { StyleSheet, View } from 'react-native';

import { HEIGHTS, useCardScale } from '@/overview/fit';
import { colors } from '@/theme';
import type { Cell } from '@axiboard/shared/overview/types';
import { CardText } from '../CardText';
import { Whole } from '../Whole';
import { ActionArea, TONES, type RunAction } from './parts';

// Strip: a cell for each day or run, column by column, and a line that says what they add up to.

const CELL_GAP = 3;
/** One line of cells, each as high as a finger needs. */
const SINGLE = 48;
/** A cell is not drawn larger than this, or a few of them would fill the card. */
const MOST = 16;
/** Smaller than this they are dots that tell nothing: the caption stays alone, as in the lowest cards of the computer. */
const LEAST = 4;
const LEVELS = [0, 0.3, 0.5, 0.75, 1] as const;

/** Its colour, and how much of it. */
function fillOf({ level, tone }: Cell): { backgroundColor: string; opacity: number } {
  if (tone && tone !== 'neutral') return { backgroundColor: TONES[tone], opacity: 0.75 };
  return level === 0 ? { backgroundColor: 'rgba(255,255,255,0.06)', opacity: 1 } : { backgroundColor: colors.accent, opacity: LEVELS[level] };
}

/** One line of cells: each can be pressed. A failed one is lower too, not to be told by its colour alone. */
function Line({ cells, onAction }: { cells: readonly Cell[]; onAction: RunAction }) {
  return (
    <View style={styles.line}>
      {cells.map((cell) => {
        const fill = <View style={[styles.fill, cell.tone === 'bad' && styles.low, fillOf(cell)]} />;
        return cell.open
          ? <ActionArea key={cell.key} action={cell.open} label={cell.title} style={styles.cell} onAction={onAction}>{fill}</ActionArea>
          : <View key={cell.key} style={styles.cell} accessible accessibilityLabel={cell.title}>{fill}</View>;
      })}
    </View>
  );
}

/** Many lines of small cells are one picture, which the caption tells: a finger could not press one of them. */
function Block({ cells, rows, size }: { cells: readonly Cell[]; rows: number; size: number }) {
  const columns = Array.from({ length: Math.ceil(cells.length / rows) }, (_, index) => cells.slice(index * rows, (index + 1) * rows));
  return (
    <View style={styles.block} aria-hidden>
      {columns.map((column) => (
        <View key={column[0]?.key} style={styles.column}>
          {column.map((cell) => <View key={cell.key} style={[styles.square, { width: size, height: size }, fillOf(cell)]} />)}
        </View>
      ))}
    </View>
  );
}

type StripProps = { cells: readonly Cell[]; rowsPerColumn: number; caption: string; /** The widget's. */ title: string; height: number; width: number; onAction: RunAction };

export function Strip({ cells, rowsPerColumn, caption, title, height, width, onAction }: StripProps) {
  const { fit, widthOf } = useCardScale();
  const { line: captionHeight } = fit.heights;
  const columns = Math.max(1, Math.ceil(cells.length / rowsPerColumn));
  const room = height - captionHeight;
  const size = Math.floor(Math.min(MOST, (width + CELL_GAP) / columns - CELL_GAP, (room + CELL_GAP) / rowsPerColumn - CELL_GAP));
  const block = size < LEAST ? null : <Block cells={cells} rows={rowsPerColumn} size={size} />;
  return (
    <>
      {rowsPerColumn === 1 ? <Line cells={cells} onAction={onAction} /> : block}
      <Whole title={title} text={caption} isCut={widthOf(caption, 13) > width} style={{ height: captionHeight }}>
        <CardText style={[styles.caption, { height: captionHeight }]} numberOfLines={1}>{caption}</CardText>
      </Whole>
    </>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', gap: CELL_GAP, height: SINGLE },
  cell: { flex: 1, justifyContent: 'flex-end', paddingVertical: 8 },
  fill: { height: '100%', borderRadius: 3 },
  low: { height: '60%' },
  block: { flexDirection: 'row', gap: CELL_GAP },
  column: { gap: CELL_GAP },
  square: { borderRadius: 3 },
  caption: { color: colors.textDim, fontSize: 13, lineHeight: HEIGHTS.line },
});
