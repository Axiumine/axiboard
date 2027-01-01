// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The side bar: enter or a click opens what a row names.
import { useEffect, useState, type ReactNode } from 'react';
import { List } from './list';
import type { LiveSessions } from './live-sessions';
import { rowOfTarget, sidebarRows, type SidebarRow } from './sidebar-model';
import { Message } from './state';
import { useTheme } from './theme';
import type { ViewTarget } from './contract';

export interface SidebarProps {
  readonly data: LiveSessions;
  readonly focused: boolean;
  /** Where the interface is now: its row is selected. */
  readonly current: ViewTarget;
  readonly onOpen: (row: SidebarRow) => void;
  /** A right click on a row. */
  readonly onMenu: (row: SidebarRow) => void;
  readonly width: number | '100%';
}

export function Sidebar({ data, focused, current, onOpen, onMenu, width }: SidebarProps): ReactNode {
  const theme = useTheme();
  const place = rowOfTarget(current);
  const [selected, setSelected] = useState(place);
  useEffect(() => setSelected(place), [place]);
  const rows = sidebarRows(data, new Set([selected, place]));
  return (
    <box width={width} flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1} backgroundColor={theme.surface}>
      {data.error ? <Message text={`Error: ${data.error}`} tone="danger" /> : null}
      {data.loading ? <Message text="Loading…" /> : null}
      <List items={rows} keyOf={(row) => row.key} row={(row) => row} focused={focused} selected={selected} onSelect={(row) => setSelected(row.key)} onOpen={onOpen} onMenu={onMenu} openOnClick filterable />
    </box>
  );
}
