// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a star has besides being there: its colour and its place among the
// pinned. Taking the star away drops both (db.ts), so undo_change puts them back.

import type Database from 'better-sqlite3';

export interface StarPlace {
  starTint: number | null;
  pinRank: number | null;
}

/** Only for a session that has its star. */
export function restoreStarPlace(database: Database.Database, sessionId: string, { starTint, pinRank }: StarPlace): void {
  database.prepare('UPDATE session_meta SET starTint = ?, pinRank = ? WHERE sessionId = ? AND starred = 1').run(starTint, pinRank, sessionId);
}
