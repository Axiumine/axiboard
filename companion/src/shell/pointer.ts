// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/** Where a menu opens, in the window: beside the pointer on a computer (pointer.web.ts), nowhere in particular on a phone. */
export type MenuPlace = { x: number; y: number; width: number; height: number };

export const menuPlace = (): MenuPlace | null => null;
