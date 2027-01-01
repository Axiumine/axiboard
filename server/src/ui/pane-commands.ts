// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What can be done with panes, as commands for useCommands (command-registry.ts); their names and their keys after the
// prefix are in commands.ts.
//
//   useCommands(paneCommands(controls, panes));   // with one pane there is only the splitting
import type { TileSide } from '@axiboard/shared/tile-layout-types';
import { titleOf, type CommandId } from './commands';
import type { Command } from './palette-model';

export type SplitDirection = 'right' | 'down';

export interface PaneControls {
  readonly split: (direction: SplitDirection) => void;
  /** Takes the pane in front out of the split: its session goes on running. */
  readonly close: () => void;
  readonly maximize: () => void;
  readonly focus: (side: TileSide) => void;
  /** Moves the border by the pane in front towards a side. */
  readonly resize: (side: TileSide) => void;
  /** Puts an open session of the list beside the pane in front. */
  readonly add: () => void;
  readonly even: () => void;
}

const SIDES: readonly TileSide[] = ['left', 'right', 'up', 'down'];

const command = (id: CommandId, run: () => void): Command => ({ id, label: titleOf(id), group: 'Session', run });

export function paneCommands(controls: PaneControls, panes: number): Command[] {
  const splitting = [command('split-right', () => controls.split('right')), command('split-down', () => controls.split('down')), command('add-to-split', controls.add)];
  if (panes < 2) return splitting;
  return [...splitting, command('close-pane', controls.close), command('maximize-pane', controls.maximize), command('even-panes', controls.even), ...SIDES.map((side) => command(`focus-pane-${side}`, () => controls.focus(side))), ...SIDES.map((side) => command(`resize-pane-${side}`, () => controls.resize(side)))];
}
