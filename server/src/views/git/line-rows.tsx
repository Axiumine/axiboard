// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The lines of a diff to pick from: a list whose rows also hear a press, a drag over them and the right button.
import type { DiffRow, Picked } from '@axiboard/shared/git-staging';
import type { MouseEvent } from '@opentui/core';
import type { ReactNode } from 'react';
import { RIGHT_BUTTON } from '../../ui/mouse';
import { sourceText } from '../../ui/plain-text';
import { Message } from '../../ui/state';
import { useTheme, type Theme } from '../../ui/theme';
import type { Cursor } from '../../ui/use-cursor';
import { PickingRow, PickingRows } from './picking-rows';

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
  const { mark, color, text } = shownOf(row, picked, theme);
  const down = (event: MouseEvent): void => {
    // The terminal's own selection of text would take the drag.
    event.preventDefault();
    cursor.click(at);
    if (event.button === RIGHT_BUTTON) mouse.menu(row);
    else mouse.press(row, event.modifiers.shift);
  };
  return <PickingRow selected={selected} focused={focused} lead={selected ? '› ' : '  '} text={`${mark}${sourceText(text)}`} color={color} onDown={down} onOver={() => mouse.over(row)} onUp={mouse.release} />;
}

export function LineRows(props: LineRowsProps): ReactNode {
  const { rows, focused, selected, onSelect } = props;
  return <PickingRows rows={rows} focused={focused} selected={selected} onSelect={onSelect} empty={<Message text="No changes" />} row={(row, at, cursor) => <Row key={row.key} row={row} at={at} cursor={cursor} lines={props} />} />;
}
