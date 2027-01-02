// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A table with a header: the rows scroll and filter as those of a list.
import type { ReactNode } from 'react';
import { nameText } from './plain-text';
import { Rows } from './rows';
import { useTheme, type Theme } from './theme';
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
  /** What the filter reads of an item, when it is more than what the row shows. */
  readonly textOf?: ((item: T) => string) | undefined;
}

interface CellProps {
  /** Without it the column takes a share of what is left. */
  readonly width: number | undefined;
  readonly align: 'right' | undefined;
  readonly text: string;
  readonly color: string;
}

function Cell({ width, align, text, color }: CellProps): ReactNode {
  const size = width === undefined ? { flexGrow: 1, flexShrink: 1, flexBasis: 0 } : { width, flexShrink: 0 };
  return (
    <box {...size} overflow="hidden" paddingRight={1} flexDirection="row" justifyContent={align === 'right' ? 'flex-end' : 'flex-start'}>
      <text wrapMode="none" truncate fg={color}>
        {nameText(text)}
      </text>
    </box>
  );
}

/** A column's own colour, else that of the row. */
function cellColor(theme: Theme, tone: Tone | undefined, selected: boolean): string {
  if (tone) return colorOf(theme, tone);
  return selected ? theme.selectedText : theme.text;
}

export function Table<T>(props: TableProps<T>): ReactNode {
  const { columns, empty, openOnClick, keyOf, focused } = props;
  const theme = useTheme();
  const shownText = (item: T): string => columns.map((column) => column.text(item)).join(' ');
  const cursor = useCursor({ ...props, textOf: props.textOf ?? shownText });
  return (
    <>
      <box height={1} flexShrink={0} flexDirection="row" paddingLeft={2}>
        {columns.map((column) => (
          <Cell key={column.title} width={column.width} align={column.align} text={column.title} color={theme.muted} />
        ))}
      </box>
      <Rows cursor={cursor} focused={focused} keyOf={keyOf} openOnClick={openOnClick} empty={empty}>
        {(item, selected) => columns.map((column) => <Cell key={column.title} width={column.width} align={column.align} text={column.text(item)} color={cellColor(theme, column.tone?.(item), selected)} />)}
      </Rows>
    </>
  );
}
