// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// visit.ts — from when on what happened in a project is new to the user.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
const DAY_MS = 86_400_000;

/** From the end of the visit before this one; during the first there is none, and the last 24 hours are told. */
const countsFrom = (sinceAt: number | null, now: number): number => sinceAt ?? now - DAY_MS;

export { countsFrom };
