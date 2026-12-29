// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The frame every dialog and the palette are drawn in: in the middle, above what is behind.
import { useTerminalDimensions } from '@opentui/react';
import type { ReactNode } from 'react';
import { useTheme } from './theme';

export function DialogBox({ title, height, children }: Readonly<{ title: string; height?: number | undefined; children: ReactNode }>): ReactNode {
  const theme = useTheme();
  const screen = useTerminalDimensions();
  const width = Math.min(Math.max(40, Math.floor(screen.width * 0.6)), screen.width);
  const tall = height === undefined ? {} : { height: Math.min(height, screen.height) };
  return (
    <box position="absolute" left={0} top={0} width="100%" height="100%" zIndex={100} alignItems="center" justifyContent="center">
      <box width={width} maxHeight={screen.height} {...tall} border borderStyle="rounded" borderColor={theme.accent} backgroundColor={theme.raised} title={` ${title} `} titleColor={theme.text} flexDirection="column" paddingLeft={1} paddingRight={1}>
        {children}
      </box>
    </box>
  );
}

export function Button({ label, focused, onPress }: Readonly<{ label: string; focused: boolean; onPress: () => void }>): ReactNode {
  const theme = useTheme();
  return (
    <box flexShrink={0} marginRight={2} onMouseDown={onPress}>
      <text fg={focused ? theme.selectedText : theme.text} bg={focused ? theme.selected : theme.surface}>
        {focused ? `[› ${label} ‹]` : `[  ${label}  ]`}
      </text>
    </box>
  );
}
