// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of a log on screen: only the ones that show are drawn, so a log of any length stays quick. The colours are
// drawn here from what the log's codes say; nothing else of them reaches the terminal.
import { TextAttributes, type BoxRenderable, type MouseEvent } from '@opentui/core';
import { useRef, type ReactNode } from 'react';
import { logTime } from '@axiboard/shared/actions-model';
import { ANSI_COLORS } from '@axiboard/shared/log-ansi';
import { Message } from '../../ui/state';
import { useTheme, type Theme } from '../../ui/theme';
import { colorOf } from '../../ui/tone';
import type { Cursor } from '../../ui/use-cursor';
import { piecesOf, type Columns, type Fold, type LogRow, type Piece } from './log-model';

/** One of the 16 colours as the theme's terminal has it; another one as it is. */
const themed = (theme: Theme, color: string | undefined): string | undefined => color && (theme.terminal.palette[ANSI_COLORS.indexOf(color)] ?? color);

function inkOf(theme: Theme, { style, hit }: Piece): { fg?: string; bg?: string; attributes: number } {
  const flags: [boolean | undefined, number][] = [
    [style.bold, TextAttributes.BOLD],
    [style.dim, TextAttributes.DIM],
    [style.italic, TextAttributes.ITALIC],
    [style.underline, TextAttributes.UNDERLINE],
    [hit, TextAttributes.INVERSE],
  ];
  const attributes = flags.reduce((all, [on, flag]) => (on ? all | flag : all), 0);
  const fg = themed(theme, style.color);
  const bg = themed(theme, style.background);
  return { attributes, ...(fg ? { fg } : {}), ...(bg ? { bg } : {}) };
}

export interface Look extends Columns {
  readonly focused: boolean;
  readonly timestamps: boolean;
  /** The columns of a line's number. */
  readonly digits: number;
  readonly isOpen: (id: string, fold: Fold) => boolean;
}

/** What stands before the words of a row: its number, its time and how far in it is. */
function gutterOf({ number, time, under }: LogRow, { digits, timestamps }: Look): string {
  const at = number === undefined ? '' : `${String(number).padStart(digits)} `;
  const clock = timestamps && time ? `${logTime(time)} ` : '';
  return `${at}${clock}${'  '.repeat(under.length)}`;
}

function foldMark(row: LogRow, look: Look): string {
  if (!row.fold) return '';
  return look.isOpen(row.id, row.fold) ? '▾ ' : '▸ ';
}

interface LineProps {
  readonly row: LogRow;
  readonly selected: boolean;
  readonly look: Look;
  readonly onPress: () => void;
}

function Line({ row, selected, look, onPress }: LineProps): ReactNode {
  const theme = useTheme();
  const marked = look.focused ? theme.selected : theme.surface;
  return (
    <box height={1} flexShrink={0} flexDirection="row" overflow="hidden" backgroundColor={selected ? marked : 'transparent'} onMouseDown={onPress}>
      <text flexShrink={0} fg={theme.accent}>
        {selected ? '› ' : '  '}
      </text>
      <text flexShrink={0} wrapMode="none" fg={theme.muted}>
        {gutterOf(row, look)}
      </text>
      <text flexShrink={0} wrapMode="none" fg={colorOf(theme, row.tone)}>
        {`${foldMark(row, look)}${row.mark ?? ''}`}
      </text>
      <box flexGrow={1} flexShrink={1} flexBasis={0} overflow="hidden">
        <text wrapMode="none" fg={colorOf(theme, row.tone)}>
          {piecesOf(row, look).map((piece, at) => (
            // The pieces of a line have no identity of their own: their place is what they are.
            <span key={at} {...inkOf(theme, piece)}>
              {piece.text}
            </span>
          ))}
        </text>
      </box>
      {row.detail ? <text flexShrink={0} wrapMode="none" fg={theme.muted}>{` ${row.detail}`}</text> : null}
    </box>
  );
}

const WHEEL: Readonly<Record<string, number>> = { up: -3, down: 3 };

interface LogLinesProps {
  readonly cursor: Cursor<LogRow>;
  readonly look: Look;
  readonly empty: string;
  readonly onWidth: (columns: number) => void;
}

export function LogLines({ cursor, look, empty, onWidth }: LogLinesProps): ReactNode {
  const box = useRef<BoxRenderable>(null);
  const measure = (): void => {
    if (box.current) {
      cursor.setHeight(box.current.height);
      onWidth(box.current.width);
    }
  };
  const wheel = (event: MouseEvent): void => cursor.move(WHEEL[String(event.scroll?.direction)] ?? 0);
  return (
    <box ref={box} flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1} overflow="hidden" onSizeChange={measure} onMouseScroll={wheel}>
      {cursor.shown.length ? null : <Message text={empty} />}
      {cursor.shown.slice(cursor.top, cursor.top + cursor.height).map((row, offset) => (
        <Line key={row.id} row={row} selected={cursor.top + offset === cursor.index} look={look} onPress={() => cursor.click(cursor.top + offset, !!row.fold)} />
      ))}
    </box>
  );
}
