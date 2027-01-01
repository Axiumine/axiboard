// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the commands of the tree reach of the interface.
import type { Link } from '../../link/link';
import type { Dialogs, Navigation } from '../../ui/contract';
import type { Preferences } from '../../ui/preferences';

export interface TerminalDeps {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly navigation: Navigation;
  readonly preferences: Preferences;
}
