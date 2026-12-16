// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/**
 * What this window shows (window-spec.ts, as JSON) when it is one of its own,
 * beside the app's main one; null in the main one. On a computer each is a page
 * apart, with its own copy of the app; on Android they share one, so there this
 * says nothing (WindowRoot is told by its activity).
 */
export const OWN_WINDOW: string | null = null;
