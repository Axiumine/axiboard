// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of a diff that takes comments, as a list with a cursor: a click stands on a row, a drag or a click with Shift
// picks lines, the right button asks for the menu.
import type { MouseEvent } from '@opentui/core';
import type { ReactNode } from 'react';
import { RIGHT_BUTTON } from '../../ui/mouse';
import { useTheme, type Theme } from '../../ui/theme';
import type { Cursor } from '../../ui/use-cursor';
import type { CommentRow } from './comment-model';
import { PickingRow, PickingRows } from './picking-rows';

export interface RowMouse {
  /** The button went down on a row. */
  readonly press: (row: CommentRow) => void;
  /** The same with Shift held: as far as this row from where the cursor is. */
  readonly extend: (row: CommentRow) => void;
  /** The pointer came to a row. */
  readonly over: (row: CommentRow) => void;
  readonly release: () => void;
  readonly menu: (row: CommentRow) => void;
}

export interface CommentRowsProps {
  readonly rows: readonly CommentRow[];
  /** The lines picked or being commented, by their index. */
  readonly chosen: { readonly first: number; readonly last: number } | null;
  readonly focused: boolean;
  readonly selected: string;
  readonly onSelect: (key: string) => void;
  readonly mouse: RowMouse;
  /** The box the rows are in, whose width they are wrapped to. */
  readonly onWidth: (width: number) => void;
}

const SIGN_COLORS = { '+': 'ok', '-': 'danger', ' ': 'text' } as const;

/** The columns of a line number. */
const NUMBER = 5;

const numberOf = (line: number | null): string => String(line ?? '').padStart(NUMBER);

interface Shown {
  readonly text: string;
  readonly color: string;
}

function cardShown(row: Extract<CommentRow, { kind: 'card' }>, theme: Theme): Shown {
  const colors = { head: row.isOutdated ? theme.warning : theme.accent, code: theme.muted, text: theme.text };
  return { text: `    ▎ ${row.text}`, color: colors[row.part] };
}

function shownOf(row: CommentRow, theme: Theme): Shown {
  if (row.kind === 'hunk') return { text: row.text, color: theme.info };
  if (row.kind === 'card') return cardShown(row, theme);
  return { text: `${numberOf(row.old)} ${numberOf(row.new)} ${row.sign} ${row.text}`, color: theme[SIGN_COLORS[row.sign]] };
}

const isChosen = (row: CommentRow, chosen: CommentRowsProps['chosen']): boolean => row.kind === 'line' && chosen !== null && row.index >= chosen.first && row.index <= chosen.last;

interface RowProps {
  readonly row: CommentRow;
  readonly at: number;
  readonly cursor: Cursor<CommentRow>;
  readonly list: CommentRowsProps;
}

function Row({ row, at, cursor, list }: RowProps): ReactNode {
  const theme = useTheme();
  const { focused, mouse, chosen } = list;
  const selected = at === cursor.index;
  const { text, color } = shownOf(row, theme);
  const down = (event: MouseEvent): void => {
    // The terminal's own selection of text would take the drag.
    event.preventDefault();
    if (event.button === RIGHT_BUTTON) {
      cursor.click(at);
      mouse.menu(row);
    } else {
      if (event.modifiers.shift) mouse.extend(row);
      else mouse.press(row);
      cursor.click(at);
    }
  };
  return <PickingRow selected={selected} focused={focused} lead={`${selected ? '›' : ' '}${isChosen(row, chosen) ? '▌' : ' '}`} text={text} color={color} onDown={down} onOver={() => mouse.over(row)} onUp={mouse.release} />;
}

export function CommentRows(props: CommentRowsProps): ReactNode {
  const { rows, focused, selected, onSelect, onWidth } = props;
  return <PickingRows rows={rows} focused={focused} selected={selected} onSelect={onSelect} onWidth={onWidth} row={(row, at, cursor) => <Row key={row.key} row={row} at={at} cursor={cursor} list={props} />} />;
}
