// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The line over the keys: the desktop's status bar. A click on the memory or the disk opens the Task Manager, one on the
// limits opens Stats; both are in the palette too.
import { useTerminalDimensions } from '@opentui/react';
import type { ReactNode } from 'react';
import { fitParts } from './fit-parts';
import type { LiveSessions } from './live-sessions';
import { useStatusFigures } from './status-figures';
import { statusParts } from './status-model';
import { useTheme } from './theme';
import { colorOf } from './tone';

export interface StatusBarProps {
  readonly data: LiveSessions;
  /** The session in front: its Claude account's limits show. */
  readonly front: string | undefined;
  /** Not drawn, as while the view is zoomed; what it shows is still read. */
  readonly hidden: boolean;
  readonly onOpen: (viewId: string) => void;
}

export function StatusBar({ data, front, hidden, onOpen }: StatusBarProps): ReactNode {
  const theme = useTheme();
  const { width } = useTerminalDimensions();
  const figures = useStatusFigures(data, front ?? '');
  if (hidden) return null;
  const parts = fitParts(statusParts(figures), width - 2);
  return (
    <box height={1} flexShrink={0} flexDirection="row" paddingLeft={1} overflow="hidden">
      {parts.map(({ id, text, tone, opens }, at) => (
        <box key={id} flexShrink={0} onMouseDown={() => (opens ? onOpen(opens) : undefined)}>
          <text wrapMode="none" fg={colorOf(theme, tone ?? 'muted')}>
            {`${at ? ' · ' : ''}${text}`}
          </text>
        </box>
      ))}
    </box>
  );
}
