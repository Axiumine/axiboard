// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A card in the top right corner, over the page: something that came by itself. It takes no key: a command, or a click,
// does what it says.
import { useTerminalDimensions } from '@opentui/react';
import type { ReactNode } from 'react';
import { useTheme } from '../../ui/theme';

const WIDTH = 50;

export interface CardProps {
  readonly title: string;
  /** What a click anywhere on it does; none where a stray click would lose something. */
  readonly onPress?: (() => void) | undefined;
  /** It may take nearly the whole height: for what has no other place to be read. */
  readonly tall?: boolean | undefined;
  readonly children: ReactNode;
}

export function Card({ title, onPress, tall = false, children }: CardProps): ReactNode {
  const theme = useTheme();
  const screen = useTerminalDimensions();
  return (
    <box
      width={Math.min(WIDTH, screen.width)}
      maxHeight={Math.max(5, tall ? screen.height - 5 : Math.floor(screen.height / 2))}
      overflow="hidden"
      flexShrink={0}
      flexDirection="column"
      border
      borderStyle="rounded"
      borderColor={theme.warning}
      backgroundColor={theme.raised}
      title={` ${title} `}
      titleColor={theme.text}
      paddingLeft={1}
      paddingRight={1}
      {...(onPress ? { onMouseDown: onPress } : {})}
    >
      {children}
    </box>
  );
}
