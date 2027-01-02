// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The side bar: enter or a click opens what a row names, "." or a right click its menu, left and right fold what it is
// under, shift and an arrow move a pinned session, "v" chooses how the sessions are grouped.
import { GROUP_MODES } from '@axiboard/shared/drawer-groups';
import { moveId } from '@axiboard/shared/pinned-order';
import { useEffect, useState, type ReactNode } from 'react';
import { act } from './act';
import { attempt } from './attempt';
import { useCommands } from './command-registry';
import type { KeyBinding, ViewTarget } from './contract';
import { useEvery } from './every';
import { filterItems } from './cursor';
import { useKeys, useShell } from './hooks';
import type { LiveSessions } from './live-sessions';
import { RIGHT_BUTTON } from './mouse';
import { usePreference } from './preferences';
import { Rows } from './rows';
import type { SidebarView } from './sidebar-marks';
import { foundRows, rowOfTarget, sidebarRows, type SidebarRow } from './sidebar-model';
import { SidebarRowText, WIDE_COLUMNS } from './sidebar-row';
import { SIDE_GROUP } from './sidebar-view';
import { Message } from './state';
import { useTheme } from './theme';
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
  /** What is set aside, folded and not read, the marks and the order (sidebar-view.ts). */
  readonly view: SidebarView;
  readonly onFold: (key: string, folded: boolean) => void;
  /** "+ N older" under a head was pressed. */
  readonly onOlder: (head: string) => void;
  /** What the row under the cursor names, as it moves. */
  readonly onAt?: ((target: ViewTarget) => void) | undefined;
}

/** How often the rows are drawn again, so that "quiet 5m" stays true. */
const MINUTE_MS = 60_000;

function useEveryMinute(): void {
  const [, setTick] = useState(0);
  useEvery(MINUTE_MS, () => setTick((was) => was + 1));
}

/** "Group sessions by", on "v" and in the palette. */
function useGrouping(): () => void {
  const { dialogs } = useShell();
  const [group, setGroup] = usePreference(SIDE_GROUP);
  const ask = async (): Promise<void> => {
    const picked = await dialogs.pick({ title: 'Group sessions by', choices: GROUP_MODES.map(([id, title]) => ({ id, title })), initial: group });
    const mode = GROUP_MODES.find(([id]) => id === picked)?.[0];
    if (mode) setGroup(mode);
  };
  const run = (): void => void ask();
  useCommands([{ id: 'sidebar-group', label: "Group the side bar's sessions by…", group: 'Shell', run }]);
  return run;
}

/** Shift and an arrow move a pinned session among the pinned ones of its project. */
function pinKeys(rows: readonly SidebarRow[], row: SidebarRow | undefined, move: (ids: string[]) => void): KeyBinding[] {
  if (!row?.pinned) return [];
  const id = String(row.target.sessionId);
  const ids = rows.flatMap((one) => (one.pinned && one.fold === row.fold ? [String(one.target.sessionId)] : []));
  return ([-1, 1] as const).flatMap((step): KeyBinding[] => {
    const to = ids.indexOf(id) + step;
    return to < 0 || to >= ids.length ? [] : [{ key: step < 0 ? 'shift+up' : 'shift+down', label: 'move', run: () => move([...moveId(ids, id, to)]) }];
  });
}

/** A row with a menu names a session, a project, a folder or older sessions. */
const hasMenu = ({ target, enter }: SidebarRow): boolean => enter === 'older' || !!(target.sessionId ?? target.projectId ?? target.folder);

interface RowKeys {
  readonly focused: boolean;
  readonly onMenu: (row: SidebarRow) => void;
  readonly fold: (key: string, folded: boolean) => void;
  readonly move: (ids: string[]) => void;
  readonly group: () => void;
}

function useRowKeys(cursor: Cursor<SidebarRow>, { focused, onMenu, fold, move, group }: RowKeys): void {
  const row = cursor.shown[cursor.index];
  const keys: KeyBinding[] = [{ key: 'v', label: 'group', run: group }];
  if (row && hasMenu(row)) keys.push({ key: '.', label: 'menu', run: () => onMenu(row) });
  const key = row?.fold;
  if (key) keys.push({ key: 'left', label: 'fold', run: () => fold(key, true) }, { key: 'right', label: 'fold', run: () => fold(key, false) });
  keys.push(...pinKeys(cursor.shown, row, move));
  useKeys(focused, keys);
}

const textOf = (row: SidebarRow): string => row.search ?? (row.heading ? '' : [row.title, row.detail, row.branch].join(' '));

const isHeading = (row: SidebarRow): boolean => row.heading === true;

/** The row of the head that a fold key is of. */
const headKey = (fold: string): string => (fold === 'others' || fold.startsWith('folder:') ? fold : `project:${fold}`);

/** Where the cursor is, and what Enter, folding and moving a pin do. */
function useSidebarCursor({ data, focused, current, onOpen, view, onFold, onOlder }: SidebarProps) {
  const { link, dialogs } = useShell();
  const block = useBlockRows();
  const place = rowOfTarget(current);
  const [selected, setSelected] = useState(place);
  useEffect(() => setSelected(place), [place]);
  const kept = new Set([selected, place]);
  const rows = sidebarRows(data, kept, block, view);
  // The filter looks in what is folded or older too, as the desktop's search does; the order memory is not told of it.
  const narrow = (query: string): SidebarRow[] => {
    const every = sidebarRows(data, kept, block, { ...view, all: true, order: (sessions) => [...sessions] });
    return foundRows(every, new Set(filterItems(every, query, textOf)));
  };
  const fold = (key: string, folded: boolean): void => {
    // The row under the cursor may be folded away: the cursor goes to its head.
    setSelected(headKey(key));
    onFold(key, folded);
  };
  const open = (row: SidebarRow): void => {
    if (row.enter === 'older') onOlder(String(row.head));
    else if (row.enter === 'fold') fold(String(row.fold), !row.folded);
    else onOpen(row);
  };
  const cursor = useCursor({ items: rows, keyOf: (row) => row.key, textOf, narrow, skips: isHeading, focused, selected, onSelect: (row) => setSelected(row.key), onMove: view.moved, onOpen: open, filterable: true });
  const move = (ids: string[]): void => void attempt(dialogs, () => act(link, 'set-pinned-order', ids)).then(data.reload);
  return { cursor, fold, move };
}

/** The second line of a row: the cursor passes over it, and a click on it leads where the row over it does. */
function Below({ row, wide, onOpen }: Readonly<{ row: SidebarRow; wide: boolean; onOpen: (row: SidebarRow) => void }>): ReactNode {
  return (
    <box flexDirection="row" flexGrow={1} flexShrink={1} flexBasis={0} onMouseDown={(event) => (event.button === RIGHT_BUTTON ? undefined : onOpen(row))}>
      <SidebarRowText row={row} selected={false} wide={wide} />
    </box>
  );
}

/** Tells the shell what the row under the cursor names, for what is made where the user is. */
function useAtRow({ projectId, folder, sessionId }: ViewTarget, onAt: SidebarProps['onAt']): void {
  useEffect(() => {
    onAt?.({ ...(projectId ? { projectId } : {}), ...(folder ? { folder } : {}), ...(sessionId ? { sessionId } : {}) });
  }, [projectId, folder, sessionId, onAt]);
}

export function Sidebar(props: SidebarProps): ReactNode {
  const { data, focused, onMenu, width, columns } = props;
  const theme = useTheme();
  useEveryMinute();
  const { cursor, fold, move } = useSidebarCursor(props);
  useAtRow(cursor.shown[cursor.index]?.target ?? {}, props.onAt);
  const group = useGrouping();
  useRowKeys(cursor, { focused, onMenu, fold, move, group });
  return (
    <box width={width} flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1} backgroundColor={theme.surface}>
      {data.error ? <Message text={`Error: ${data.error}`} tone="danger" /> : null}
      {data.loading ? <Message text="Loading…" /> : null}
      <Rows cursor={cursor} focused={focused} keyOf={(row) => row.key} openOnClick onMenu={onMenu}>
        {(row, isSelected) => (row.below ? <Below row={row} wide={columns >= WIDE_COLUMNS} onOpen={props.onOpen} /> : <SidebarRowText row={row} selected={isSelected} wide={columns >= WIDE_COLUMNS} />)}
      </Rows>
    </box>
  );
}
