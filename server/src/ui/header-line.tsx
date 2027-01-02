// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The line over a page about what it shows, with its actions at the end: a right click anywhere on the line opens their
// menu, and so does a press on the mark.
import type { MouseEvent } from '@opentui/core';
import type { ReactNode } from 'react';
import { RIGHT_BUTTON } from './mouse';
import { useTheme } from './theme';
import type { Width } from './use-width';

const MENU = ' ⋯ ';

/** The columns the mark takes, for what has to fit beside it. */
export const MENU_WIDTH = MENU.length;

interface HeaderLineProps {
  /** The width of the line, as what is on it is fitted to it. */
  readonly measured: Pick<Width, 'ref' | 'measure'>;
  readonly onMenu: () => void;
  readonly children: ReactNode;
}

export function HeaderLine({ measured, onMenu, children }: HeaderLineProps): ReactNode {
  const theme = useTheme();
  const press = (event: MouseEvent): void => {
    if (event.button === RIGHT_BUTTON) onMenu();
  };
  const open = (event: MouseEvent): void => {
    // The line under the button would open the menu again.
    event.stopPropagation();
    onMenu();
  };
  return (
    <box ref={measured.ref} onSizeChange={measured.measure} height={1} flexShrink={0} flexDirection="row" backgroundColor={theme.surface} onMouseDown={press}>
      {children}
      <box flexShrink={0} onMouseDown={open}>
        <text fg={theme.muted}>{MENU}</text>
      </box>
    </box>
  );
}
