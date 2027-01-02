// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keyboard shortcuts and the log of the computer, for a paired device (src/main/remote-shortcuts.ts, remote-installation.ts).

import type { CommandId, ShortcutChanges } from '../agents-actions-commands';
import type { Maybe } from './maybe';

export interface DeviceShortcuts {
  /** The computer is a Mac: other first keys, and others that cannot be taken. */
  isMac: boolean;
  changes: ShortcutChanges;
}

/** What a command's keys become: a combination, none (null), or its first ones with `isFirst`. `take` takes them from the command that has them. */
export interface DeviceShortcutChange {
  keys?: Maybe<string>;
  isFirst?: Maybe<boolean>;
  take?: Maybe<boolean>;
}

export type DeviceShortcutSaved = { ok: true } | { ok: false; usedBy: CommandId } | { ok: false; error: string };

/** A piece of the log: whole lines, and the byte it begins at, to ask for what is before it. 0: nothing is. */
export interface ComputerLogPiece {
  text: string;
  from: number;
}
