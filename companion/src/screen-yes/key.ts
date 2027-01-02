// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The name of the key that signs a yes to the screen of one computer: each has its own,
// known by the computer's own key, so pairing it again finds the same one.

export const screenKeyName = (desktopKey: string): string => `axiboard.screen.${desktopKey}`;
