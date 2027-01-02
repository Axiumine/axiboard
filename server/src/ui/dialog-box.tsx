// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The frame every dialog and the palette are drawn in: in the middle, above what is behind.
import { useTerminalDimensions } from '@opentui/react';
import type { ReactNode } from 'react';
import { nameText } from './plain-text';
import { useTheme } from './theme';

/** How wide a dialog is on a screen this wide: at least `least` columns, where the screen has them. */
export const dialogWidth = (screen: number, least = 0): number => Math.min(Math.max(40, Math.floor(screen * 0.6), least), screen);

interface DialogBoxProps {
  readonly title: string;
  readonly height?: number | undefined;
  readonly least?: number | undefined;
  readonly children: ReactNode;
}

export function DialogBox({ title, height, least, children }: DialogBoxProps): ReactNode {
  const theme = useTheme();
  const screen = useTerminalDimensions();
  const width = dialogWidth(screen.width, least);
  const tall = height === undefined ? {} : { height: Math.min(height, screen.height) };
  return (
    <box position="absolute" left={0} top={0} width="100%" height="100%" zIndex={100} alignItems="center" justifyContent="center">
      <box width={width} maxHeight="100%" {...tall} border borderStyle="rounded" borderColor={theme.accent} backgroundColor={theme.raised} title={` ${nameText(title)} `} titleColor={theme.text} flexDirection="column" paddingLeft={1} paddingRight={1}>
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
