// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The windows of a computer's app know each other through this (windows.web.ts).
// On a phone they share everything already.

/** `look`: the app's colours changed. `computer`: the computer in use is reached another way. */
export type Told = 'look' | 'computer';

export function tellWindows(_what: Told): void {}

/** Closes the windows of their own, each after what it has to save; false when the user kept one. */
export const closeOwnWindows = async (): Promise<boolean> => true;
