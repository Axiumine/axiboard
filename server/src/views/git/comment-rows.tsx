// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of a diff that takes comments, as a list with a cursor: a click stands on a row, a drag or a click with Shift
// picks lines, the right button asks for the menu.
import type { BoxRenderable, MouseEvent } from '@opentui/core';
import { useRef, type ReactNode } from 'react';
import { RIGHT_BUTTON } from '../../ui/mouse';
import { useTheme, type Theme } from '../../ui/theme';
import { useCursor, type Cursor } from '../../ui/use-cursor';
import type { CommentRow } from './comment-model';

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
  const marked = focused ? theme.selected : theme.surface;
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
  return (
    <box height={1} flexShrink={0} flexDirection="row" backgroundColor={selected ? marked : 'transparent'} onMouseDown={down} onMouseOver={() => mouse.over(row)} onMouseUp={mouse.release}>
      <text selectable={false} flexShrink={0} fg={theme.accent}>
        {`${selected ? '›' : ' '}${isChosen(row, chosen) ? '▌' : ' '}`}
      </text>
      <text selectable={false} flexShrink={1} wrapMode="none" truncate fg={selected ? theme.selectedText : color}>
        {text}
      </text>
    </box>
  );
}

const WHEEL: Readonly<Record<string, number>> = { up: -3, down: 3 };

export function CommentRows(props: CommentRowsProps): ReactNode {
  const { rows, focused, selected, onSelect, onWidth } = props;
  const cursor = useCursor({ items: rows, keyOf: (row) => row.key, textOf: (row) => row.text, focused, selected, onSelect: (row) => onSelect(row.key) });
  const box = useRef<BoxRenderable>(null);
  const measure = (): void => {
    if (box.current) {
      cursor.setHeight(box.current.height);
      onWidth(box.current.width);
    }
  };
  return (
    <box ref={box} flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1} overflow="hidden" onSizeChange={measure} onMouseScroll={(event) => cursor.move(WHEEL[String(event.scroll?.direction)] ?? 0)}>
      {rows.slice(cursor.top, cursor.top + cursor.height).map((row, offset) => (
        <Row key={row.key} row={row} at={cursor.top + offset} cursor={cursor} list={props} />
      ))}
    </box>
  );
}
