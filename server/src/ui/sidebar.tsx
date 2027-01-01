// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The side bar: enter or a click opens what a row names, "." or a right click its menu, left and right fold a project.
import { useEffect, useState, type ReactNode } from 'react';
import { useEvery } from './every';
import { useKeys } from './hooks';
import type { LiveSessions } from './live-sessions';
import { Rows } from './rows';
import type { SidebarView } from './sidebar-marks';
import { rowOfTarget, sidebarRows, type SidebarRow } from './sidebar-model';
import { SidebarRowText, WIDE_COLUMNS } from './sidebar-row';
import { Message } from './state';
import { useTheme } from './theme';
import type { KeyBinding, ViewTarget } from './contract';
import { useCursor, type Cursor } from './use-cursor';
import { useBlockRows } from './waiting';

export interface SidebarProps {
  readonly data: LiveSessions;
  readonly focused: boolean;
  /** Where the interface is now: its row is selected. */
  readonly current: ViewTarget;
  readonly onOpen: (row: SidebarRow) => void;
  /** A right click on a row. */
  readonly onMenu: (row: SidebarRow) => void;
  readonly width: number | '100%';
  /** The columns it has: a row says more where there is room. */
  readonly columns: number;
  /** What is set aside, folded and not read, the branches and the order (sidebar-view.ts). */
  readonly view: SidebarView;
  readonly onFold: (projectId: string, folded: boolean) => void;
}

/** How often the rows are drawn again, so that "quiet 5m" stays true. */
const MINUTE_MS = 60_000;

function useEveryMinute(): void {
  const [, setTick] = useState(0);
  useEvery(MINUTE_MS, () => setTick((was) => was + 1));
}

/** "." opens the menu of the row, left and right fold and unfold its project. */
function useRowKeys(cursor: Cursor<SidebarRow>, { focused, onMenu, fold }: { focused: boolean; onMenu: (row: SidebarRow) => void; fold: (projectId: string, folded: boolean) => void }): void {
  const row = cursor.shown[cursor.index];
  const project = row?.target.projectId;
  const keys: KeyBinding[] = [];
  if (row && (project ?? row.target.sessionId)) keys.push({ key: '.', label: 'menu', run: () => onMenu(row) });
  if (project) keys.push({ key: 'left', label: 'fold', run: () => fold(project, true) }, { key: 'right', label: 'fold', run: () => fold(project, false) });
  useKeys(focused, keys);
}

const textOf = (row: SidebarRow): string => [row.title, row.detail, row.branch].join(' ');

export function Sidebar({ data, focused, current, onOpen, onMenu, width, columns, view, onFold }: SidebarProps): ReactNode {
  const theme = useTheme();
  const block = useBlockRows();
  useEveryMinute();
  const place = rowOfTarget(current);
  const [selected, setSelected] = useState(place);
  useEffect(() => setSelected(place), [place]);
  const rows = sidebarRows(data, new Set([selected, place]), block, view);
  const cursor = useCursor({ items: rows, keyOf: (row) => row.key, textOf, focused, selected, onSelect: (row) => setSelected(row.key), onOpen, filterable: true });
  const fold = (projectId: string, folded: boolean): void => {
    // The row under the cursor may be folded away: the cursor goes to its project's.
    setSelected(`project:${projectId}`);
    onFold(projectId, folded);
  };
  useRowKeys(cursor, { focused, onMenu, fold });
  return (
    <box width={width} flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1} backgroundColor={theme.surface}>
      {data.error ? <Message text={`Error: ${data.error}`} tone="danger" /> : null}
      {data.loading ? <Message text="Loading…" /> : null}
      <Rows cursor={cursor} focused={focused} keyOf={(row) => row.key} openOnClick onMenu={onMenu}>
        {(row, isSelected) => <SidebarRowText row={row} selected={isSelected} wide={columns >= WIDE_COLUMNS} />}
      </Rows>
    </box>
  );
}
