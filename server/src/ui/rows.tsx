// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The part of List and Table that scrolls: the filter line, the rows that show, the mouse.
import type { BoxRenderable, MouseEvent } from '@opentui/core';
import { useRef, type ReactNode } from 'react';
import { useShell } from './hooks';
import { RIGHT_BUTTON } from './mouse';
import { Message } from './state';
import './text-keys';
import { useTheme } from './theme';
import type { Cursor } from './use-cursor';

export interface RowsProps<T> {
  readonly cursor: Cursor<T>;
  readonly focused: boolean;
  readonly keyOf: (item: T) => string;
  readonly openOnClick?: boolean | undefined;
  /** A right click on a row: the cursor goes to it, and this opens its menu. */
  readonly onMenu?: ((item: T) => void) | undefined;
  /** What to say when there is no item. */
  readonly empty?: string | undefined;
  /** What one row holds, after the mark of the cursor. */
  readonly children: (item: T, selected: boolean) => ReactNode;
}

function FilterLine({ cursor, focused }: Readonly<{ cursor: Cursor<unknown>; focused: boolean }>): ReactNode {
  const theme = useTheme();
  const { keysFree } = useShell();
  return (
    <box height={1} flexShrink={0} flexDirection="row">
      <text fg={theme.accent}>{'/ '}</text>
      <input selectionOccupancy="boundary" flexGrow={1} focused={cursor.filtering && focused && keysFree} value={cursor.filter} onInput={cursor.setFilter} textColor={theme.text} focusedTextColor={theme.text} />
    </box>
  );
}

function Row<T>({ item, at, rows }: Readonly<{ item: T; at: number; rows: RowsProps<T> }>): ReactNode {
  const theme = useTheme();
  const { cursor, focused, openOnClick, onMenu, children } = rows;
  const press = (button: number): void => {
    if (button !== RIGHT_BUTTON || !onMenu) {
      cursor.click(at, openOnClick);
      return;
    }
    cursor.keep();
    cursor.to(at);
    onMenu(item);
  };
  const selected = at === cursor.index;
  const marked = focused ? theme.selected : theme.surface;
  const background = selected ? marked : 'transparent';
  return (
    <box height={1} flexShrink={0} flexDirection="row" backgroundColor={background} onMouseDown={(event) => press(event.button)}>
      <text flexShrink={0} fg={theme.accent}>
        {selected ? '› ' : '  '}
      </text>
      {children(item, selected)}
    </box>
  );
}

const WHEEL: Readonly<Record<string, number>> = { up: -3, down: 3 };

const wheel = (event: MouseEvent): number => WHEEL[String(event.scroll?.direction)] ?? 0;

/** The line of a list or a table with nothing to show. */
function Nothing({ cursor, empty }: Readonly<{ cursor: Cursor<unknown>; empty: string | undefined }>): ReactNode {
  if (cursor.shown.length > 0) return null;
  if (cursor.filter) return <Message text="Nothing matches" />;
  return empty ? <Message text={empty} /> : null;
}

export function Rows<T>(rows: RowsProps<T>): ReactNode {
  const { cursor, focused, keyOf } = rows;
  const box = useRef<BoxRenderable>(null);
  const measure = (): void => {
    if (box.current) cursor.setHeight(box.current.height);
  };
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {cursor.filtering || cursor.filter ? <FilterLine cursor={cursor} focused={focused} /> : null}
      <box ref={box} flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1} overflow="hidden" onSizeChange={measure} onMouseScroll={(event) => cursor.move(wheel(event))}>
        <Nothing cursor={cursor} empty={rows.empty} />
        {cursor.shown.slice(cursor.top, cursor.top + cursor.height).map((item, offset) => (
          <Row key={keyOf(item)} item={item} at={cursor.top + offset} rows={rows} />
        ))}
      </box>
    </box>
  );
}
