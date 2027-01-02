// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni

/** What has no room, or no keys, on a phone: its editor never has them, and its settings do not name them. A tablet and a computer do. */
export const WIDE_ONLY: readonly string[] = ['minimap', 'vim'];

/** Whether a setting of the computer, by its key, is shown in an area this wide. */
export const isSettingHere = (key: string, isWide: boolean): boolean => isWide || !WIDE_ONLY.some((name) => key === `editorPrefs.${name}`);
