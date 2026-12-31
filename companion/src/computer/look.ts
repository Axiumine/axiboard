// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { regions } from '@/app-theme/active';
import { ON_COMPUTER } from '@/shell/words';
import { colors, spacing } from '@/theme';

// Where the app looks as Axiboard itself does on a computer, not as it does on
// a phone or on DeX: a sidebar of its own colour with the strip of tabs on top,
// the workspace beside it, a status bar under both. The sizes are the phone's,
// drawn smaller as a whole (desktop/src/zoom.ts).

/** The lists of the sidebar; the other tabs (Stats, the Task Manager, Settings) are the workspace's. */
const SIDE_TABS: readonly string[] = ['projects', 'plans', 'opened'];
export const isSideTab = (name: string): boolean => SIDE_TABS.includes(name);

/** Behind the lists that are in the sidebar on a computer. */
export const SIDE_BACKGROUND = ON_COMPUTER ? (regions?.sidebar?.background ?? colors.surface) : colors.background;

/** The status bar under the sidebar and the workspace (StatusBar.tsx). */
export const STATUS_BAR_HEIGHT = 28;

/** A field in the sidebar: drawn by its border, on a background the fields of a phone have. */
export const SIDE_FIELD = ON_COMPUTER ? { backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border } : {};

/** The left edge of what tops a list: Needs you, the search, the switch, the buttons and the filters. */
export const SIDE_EDGE = ON_COMPUTER ? 10 : spacing.lg;
