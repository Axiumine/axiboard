// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the diffs whose lines are picked share: their rows as a list with a cursor, scrolled by it and by the wheel,
// where each row hears the mouse, and the keys that pick lines with Shift.
import type { BoxRenderable, MouseEvent } from '@opentui/core';
import { useRef, type ReactNode } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { useTheme } from '../../ui/theme';
import { useCursor, type Cursor } from '../../ui/use-cursor';

const WHEEL: Readonly<Record<string, number>> = { up: -3, down: 3 };

interface PickingRowProps {
  readonly selected: boolean;
  readonly focused: boolean;
  /** What stands before the text, as the mark of the cursor. */
  readonly lead: string;
  readonly text: string;
  /** Of the text, while the cursor is not on the row. */
  readonly color: string;
  readonly onDown: (event: MouseEvent) => void;
  readonly onOver: () => void;
  readonly onUp: () => void;
}

export function PickingRow({ selected, focused, lead, text, color, onDown, onOver, onUp }: PickingRowProps): ReactNode {
  const theme = useTheme();
  const marked = focused ? theme.selected : theme.surface;
  return (
    <box height={1} flexShrink={0} flexDirection="row" backgroundColor={selected ? marked : 'transparent'} onMouseDown={onDown} onMouseOver={onOver} onMouseUp={onUp}>
      <text selectable={false} flexShrink={0} fg={theme.accent}>
        {lead}
      </text>
      <text selectable={false} flexShrink={1} wrapMode="none" truncate fg={selected ? theme.selectedText : color}>
        {text}
      </text>
    </box>
  );
}

interface Listed {
  readonly key: string;
  readonly text: string;
}

interface PickingRowsProps<T extends Listed> {
  readonly rows: readonly T[];
  readonly focused: boolean;
  readonly selected: string | null;
  readonly onSelect: (key: string) => void;
  /** The width of the box the rows are in, for who wraps them to it. */
  readonly onWidth?: ((width: number) => void) | undefined;
  /** What stands in the list while it has no row. */
  readonly empty?: ReactNode;
  readonly row: (row: T, at: number, cursor: Cursor<T>) => ReactNode;
}

export function PickingRows<T extends Listed>({ rows, focused, selected, onSelect, onWidth, empty, row: drawn }: PickingRowsProps<T>): ReactNode {
  const cursor = useCursor({ items: rows, keyOf: (row) => row.key, textOf: (row) => row.text, focused, selected, onSelect: (row) => onSelect(row.key) });
  const box = useRef<BoxRenderable>(null);
  const measure = (): void => {
    if (box.current) {
      cursor.setHeight(box.current.height);
      onWidth?.(box.current.width);
    }
  };
  return (
    <box ref={box} flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1} overflow="hidden" onSizeChange={measure} onMouseScroll={(event) => cursor.move(WHEEL[String(event.scroll?.direction)] ?? 0)}>
      {rows.length ? null : empty}
      {rows.slice(cursor.top, cursor.top + cursor.height).map((row, offset) => drawn(row, cursor.top + offset, cursor))}
    </box>
  );
}

/** Shift and an arrow, or `k` and `j`, take the cursor a row up or down and pick the lines on the way. */
export const selectKeys = (step: (by: 1 | -1) => void): KeyBinding[] => [
  { key: 'shift+up', label: 'select', run: () => step(-1) },
  { key: 'shift+down', label: 'select', run: () => step(1) },
  { key: 'shift+k', run: () => step(-1) },
  { key: 'shift+j', run: () => step(1) },
];
