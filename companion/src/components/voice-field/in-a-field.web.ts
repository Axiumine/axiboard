// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/** Whether the user is writing somewhere, an editor or a terminal included: those are pages of their own. */
export const isInAField = (): boolean => document.activeElement?.matches('input, textarea, iframe') ?? false;
