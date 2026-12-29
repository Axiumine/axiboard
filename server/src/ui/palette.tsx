// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The command palette.
import type { ReactNode } from 'react';
import { Above } from './dialog-layer';
import { choicesFor, type Command } from './palette-model';
import { Picker } from './picker';

export interface PaletteProps {
  readonly commands: readonly Command[];
  readonly recent: readonly string[];
  /** The command chosen, or null when the palette is left. */
  readonly onDone: (command: Command | null) => void;
}

export function Palette({ commands, recent, onDone }: PaletteProps): ReactNode {
  return (
    <Above>
      <Picker title="Go to or run" choicesFor={(query) => choicesFor(commands, recent, query)} answer={(id) => onDone(commands.find((command) => command.id === id) ?? null)} />
    </Above>
  );
}
