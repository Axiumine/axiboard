// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A table with a header: the rows scroll and filter as those of a list.
import type { ReactNode } from 'react';
import { Rows } from './rows';
import { Message } from './state';
import { useTheme } from './theme';
import { colorOf, type Tone } from './tone';
import { useCursor, type CursorOptions } from './use-cursor';

export interface Column<T> {
  readonly title: string;
  /** In characters. A column without it takes a share of what is left. */
  readonly width?: number | undefined;
  readonly align?: 'right' | undefined;
  readonly text: (item: T) => string;
  readonly tone?: ((item: T) => Tone | undefined) | undefined;
}

export interface TableProps<T> extends Omit<CursorOptions<T>, 'textOf'> {
  readonly columns: readonly Column<T>[];
  readonly empty?: string | undefined;
  readonly openOnClick?: boolean | undefined;
}

function Cell<T>({ column, text, color }: { column: Column<T>; text: string; color: string }): ReactNode {
  const size = column.width === undefined ? { flexGrow: 1, flexShrink: 1, flexBasis: 0 } : { width: column.width, flexShrink: 0 };
  return (
    <box {...size} overflow="hidden" paddingRight={1} flexDirection="row" justifyContent={column.align === 'right' ? 'flex-end' : 'flex-start'}>
      <text wrapMode="none" truncate fg={color}>
        {text}
      </text>
    </box>
  );
}

export function Table<T>(props: TableProps<T>): ReactNode {
  const { columns, empty, openOnClick, keyOf, focused } = props;
  const theme = useTheme();
  const textOf = (item: T): string => columns.map((column) => column.text(item)).join(' ');
  const cursor = useCursor({ ...props, textOf });
  return (
    <>
      <box height={1} flexShrink={0} flexDirection="row" paddingLeft={2}>
        {columns.map((column) => (
          <Cell key={column.title} column={column} text={column.title} color={theme.muted} />
        ))}
      </box>
      <Rows cursor={cursor} focused={focused} keyOf={keyOf} openOnClick={openOnClick}>
        {(item, selected) => columns.map((column) => <Cell key={column.title} column={column} text={column.text(item)} color={column.tone?.(item) ? colorOf(theme, column.tone(item)) : selected ? theme.selectedText : theme.text} />)}
      </Rows>
      {cursor.shown.length === 0 && (empty || cursor.filter) ? <Message text={cursor.filter ? 'Nothing matches' : (empty ?? '')} /> : null}
    </>
  );
}
