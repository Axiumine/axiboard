// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/** The text selected now, in the page. */
export const currentSelection = (): string => window.getSelection()?.toString() ?? '';
