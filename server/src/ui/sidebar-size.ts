// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The side bar's width and whether it is hidden, kept over a restart, and the commands that change them.
import { useTerminalDimensions } from '@opentui/react';
import { useCommands } from './command-registry';
import { titleOf, type CommandId } from './commands';
import type { Command } from './palette-model';
import { preference, usePreference } from './preferences';
import type { ShellState } from './use-shell-actions';

export const SIDEBAR_WIDTH = preference<number>('sidebar.width', 32, (stored) => (typeof stored === 'number' ? stored : undefined));

export const SIDEBAR_HIDDEN = preference<boolean>('sidebar.hidden', false, (stored) => (typeof stored === 'boolean' ? stored : undefined));

/** Under this many columns the side bar folds: it takes the whole width while it has the keyboard. */
export const NARROW_COLUMNS = 100;

const NARROWEST = 20;
const WIDEST = 60;
const STEP = 4;

/** Between the narrowest and the widest, and never over half of the screen. */
export const clampWidth = (width: number, columns: number): number => Math.max(NARROWEST, Math.min(Math.round(width), WIDEST, Math.floor(columns / 2)));

export interface SidebarSize {
  /** The columns it takes beside the view, its line included. */
  readonly width: number;
  /** Hidden, it shows only while it has the keyboard. */
  readonly hidden: boolean;
  /** As a drag of its line asks. */
  readonly resize: (width: number) => void;
}

const command = (id: CommandId, run: () => void): Command => ({ id, label: titleOf(id), group: 'Shell', run });

export function useSidebarSize({ area, setArea, zoomed }: Pick<ShellState, 'area' | 'setArea' | 'zoomed'>): SidebarSize {
  const columns = useTerminalDimensions().width;
  const narrow = columns < NARROW_COLUMNS;
  const [stored, setStored] = usePreference(SIDEBAR_WIDTH);
  const [hidden, setHidden] = usePreference(SIDEBAR_HIDDEN);
  const width = clampWidth(stored, columns);
  const resize = (next: number): void => setStored(clampWidth(next, columns));
  const toggle = (): void => {
    // A narrow screen shows the side bar with the keyboard alone: there is nothing to keep.
    if (narrow) {
      setArea(area === 'sidebar' ? 'main' : 'sidebar');
      return;
    }
    // A zoomed view covers the side bar, hidden or not.
    const show = hidden || zoomed;
    setHidden(!show);
    setArea(show ? 'sidebar' : 'main');
  };
  const sizes = [command('narrower-sidebar', () => resize(width - STEP)), command('wider-sidebar', () => resize(width + STEP))];
  // Where the side bar takes the whole screen, its width is not seen.
  useCommands([command('toggle-sidebar', toggle), ...(narrow ? [] : sizes)]);
  return { width, hidden, resize };
}
