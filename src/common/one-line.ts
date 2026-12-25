// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Dictated words on one line, for whoever writes them: nothing in them may
// press Enter, or be a key to a terminal.

/** The spaces of a text, and all that a terminal would take for a key. */
const NOT_WRITING = /[\s\p{Cc}\p{Zl}\p{Zp}]+/gu;

export const asOneLine = (text: string): string => text.replace(NOT_WRITING, ' ').trim();
