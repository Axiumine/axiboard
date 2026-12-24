// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// session-words.ts — how the widgets call a session, and how they count.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

/** The name of a session, as the lists have it for one that has none yet. */
const nameOf = (title: string): string => title || 'New session';

/** “1 session”, “3 sessions”. */
const countOf = (count: number, one: string): string => `${count.toLocaleString('en-US')} ${one}${count === 1 ? '' : 's'}`;

export { countOf, nameOf };
