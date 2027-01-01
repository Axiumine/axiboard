// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A list beside its detail. Too narrow for both, it shows the side that has the keyboard.
import type { BoxRenderable } from '@opentui/core';
import { useRef, useState, type ReactNode } from 'react';
import { useTheme } from './theme';

/** Under this many columns there is room for one side only. */
export const SPLIT_COLUMNS = 80;

export interface SplitProps {
  readonly left: ReactNode;
  readonly right: ReactNode;
  /** The side with the keyboard. */
  readonly side: 'left' | 'right';
  /** The share of the left side, 0.35 without it. */
  readonly ratio?: number | undefined;
  /** A click on a side gives it the keyboard. */
  readonly onSide?: ((side: 'left' | 'right') => void) | undefined;
  /** The right side is gone: the left one takes all, and stays as it was drawn. */
  readonly alone?: boolean | undefined;
}

export function Split({ left, right, side, ratio = 0.35, onSide, alone = false }: SplitProps): ReactNode {
  const theme = useTheme();
  const box = useRef<BoxRenderable>(null);
  const [width, setWidth] = useState(200);
  const narrow = width < SPLIT_COLUMNS;
  const divider = side === 'right' ? theme.accent : theme.border;
  const measure = (): void => {
    if (box.current) setWidth(box.current.width);
  };
  const pane = (name: 'left' | 'right', content: ReactNode, size: object): ReactNode => (
    <box {...size} flexDirection="column" minHeight={1} visible={!narrow || side === name} onMouseDown={() => onSide?.(name)}>
      {content}
    </box>
  );
  return (
    <box ref={box} flexDirection="row" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1} onSizeChange={measure}>
      {pane('left', left, narrow || alone ? { flexGrow: 1 } : { width: Math.max(20, Math.floor(width * ratio)), flexShrink: 0 })}
      {narrow || alone ? null : <box width={1} flexShrink={0} border={['left']} borderColor={divider} />}
      {alone ? null : pane('right', right, { flexGrow: 1, flexShrink: 1, flexBasis: 0 })}
    </box>
  );
}
