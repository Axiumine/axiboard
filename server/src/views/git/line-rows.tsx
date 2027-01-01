// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The lines of a diff to pick from: a list whose rows also hear a press, a drag over them and the right button.
import type { DiffRow, Picked } from '@axiboard/shared/git-staging';
import type { BoxRenderable, MouseEvent } from '@opentui/core';
import { useRef, type ReactNode } from 'react';
import { RIGHT_BUTTON } from '../../ui/mouse';
import { sourceText } from '../../ui/plain-text';
import { Message } from '../../ui/state';
import { useTheme, type Theme } from '../../ui/theme';
import { useCursor, type Cursor } from '../../ui/use-cursor';

export interface LineMouse {
  /** The button went down on a row; `range` with Shift held. */
  readonly press: (row: DiffRow, range: boolean) => void;
  /** The pointer came to a row. */
  readonly over: (row: DiffRow) => void;
  readonly release: () => void;
  readonly menu: (row: DiffRow) => void;
}

export interface LineRowsProps {
  readonly rows: readonly DiffRow[];
  readonly picked: Picked;
  readonly focused: boolean;
  readonly selected: string | null;
  readonly onSelect: (key: string) => void;
  readonly mouse: LineMouse;
}

/** A line that can be picked: not one of the context around it. */
export const changeOf = (row: DiffRow | undefined): Extract<DiffRow, { kind: 'line' }> | null => (row?.kind === 'line' && (row.lineKind === 'add' || row.lineKind === 'remove') ? row : null);

interface Shown {
  readonly mark: string;
  readonly color: string;
  readonly text: string;
}

function shownOf(row: DiffRow, picked: Picked, theme: Theme): Shown {
  if (row.kind === 'hunk') return { mark: '', color: theme.info, text: row.text };
  if (row.kind === 'meta') return { mark: '', color: theme.muted, text: row.text };
  const change = changeOf(row);
  if (!change) return { mark: '    ', color: theme.text, text: row.text };
  return { mark: picked.has(change.index) ? '[x] ' : '[ ] ', color: change.lineKind === 'add' ? theme.ok : theme.danger, text: row.text };
}

interface RowProps {
  readonly row: DiffRow;
  readonly at: number;
  readonly cursor: Cursor<DiffRow>;
  readonly lines: LineRowsProps;
}

function Row({ row, at, cursor, lines }: RowProps): ReactNode {
  const theme = useTheme();
  const { picked, focused, mouse } = lines;
  const selected = at === cursor.index;
  const marked = focused ? theme.selected : theme.surface;
  const { mark, color, text } = shownOf(row, picked, theme);
  const down = (event: MouseEvent): void => {
    // The terminal's own selection of text would take the drag.
    event.preventDefault();
    cursor.click(at);
    if (event.button === RIGHT_BUTTON) mouse.menu(row);
    else mouse.press(row, event.modifiers.shift);
  };
  return (
    <box height={1} flexShrink={0} flexDirection="row" backgroundColor={selected ? marked : 'transparent'} onMouseDown={down} onMouseOver={() => mouse.over(row)} onMouseUp={mouse.release}>
      <text selectable={false} flexShrink={0} fg={theme.accent}>
        {selected ? '› ' : '  '}
      </text>
      <text selectable={false} flexShrink={1} wrapMode="none" truncate fg={selected ? theme.selectedText : color}>
        {`${mark}${sourceText(text)}`}
      </text>
    </box>
  );
}

const WHEEL: Readonly<Record<string, number>> = { up: -3, down: 3 };

export function LineRows(props: LineRowsProps): ReactNode {
  const { rows, focused, selected, onSelect } = props;
  const cursor = useCursor({ items: rows, keyOf: (row) => row.key, textOf: (row) => row.text, focused, selected, onSelect: (row) => onSelect(row.key) });
  const box = useRef<BoxRenderable>(null);
  const measure = (): void => {
    if (box.current) cursor.setHeight(box.current.height);
  };
  return (
    <box ref={box} flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1} overflow="hidden" onSizeChange={measure} onMouseScroll={(event) => cursor.move(WHEEL[String(event.scroll?.direction)] ?? 0)}>
      {rows.length ? null : <Message text="No changes" />}
      {rows.slice(cursor.top, cursor.top + cursor.height).map((row, offset) => (
        <Row key={row.key} row={row} at={cursor.top + offset} cursor={cursor} lines={props} />
      ))}
    </box>
  );
}
