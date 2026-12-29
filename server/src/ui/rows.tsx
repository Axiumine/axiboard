// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The part of List and Table that scrolls: the filter line, the rows that show, the mouse.
import type { BoxRenderable, MouseEvent } from '@opentui/core';
import { useRef, type ReactNode } from 'react';
import { useShell } from './hooks';
import { useTheme } from './theme';
import type { Cursor } from './use-cursor';

export interface RowsProps<T> {
  readonly cursor: Cursor<T>;
  readonly focused: boolean;
  readonly keyOf: (item: T) => string;
  readonly openOnClick?: boolean | undefined;
  /** What one row holds, after the mark of the cursor. */
  readonly children: (item: T, selected: boolean) => ReactNode;
}

function FilterLine<T>({ cursor, focused }: { cursor: Cursor<T>; focused: boolean }): ReactNode {
  const theme = useTheme();
  const { keysFree } = useShell();
  return (
    <box height={1} flexShrink={0} flexDirection="row">
      <text fg={theme.accent}>{'/ '}</text>
      <input flexGrow={1} focused={cursor.filtering && focused && keysFree} value={cursor.filter} onInput={cursor.setFilter} textColor={theme.text} focusedTextColor={theme.text} />
    </box>
  );
}

function Row<T>({ item, at, rows }: { item: T; at: number; rows: RowsProps<T> }): ReactNode {
  const theme = useTheme();
  const { cursor, focused, openOnClick, children } = rows;
  const selected = at === cursor.index;
  const background = selected ? (focused ? theme.selected : theme.surface) : 'transparent';
  return (
    <box height={1} flexShrink={0} flexDirection="row" backgroundColor={background} onMouseDown={() => cursor.click(at, openOnClick)}>
      <text flexShrink={0} fg={theme.accent}>
        {selected ? '› ' : '  '}
      </text>
      {children(item, selected)}
    </box>
  );
}

const wheel = (event: MouseEvent): number => (event.scroll?.direction === 'up' ? -3 : event.scroll?.direction === 'down' ? 3 : 0);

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
        {cursor.shown.slice(cursor.top, cursor.top + cursor.height).map((item, offset) => (
          <Row key={keyOf(item)} item={item} at={cursor.top + offset} rows={rows} />
        ))}
      </box>
    </box>
  );
}
