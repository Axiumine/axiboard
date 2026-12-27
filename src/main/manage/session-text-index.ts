// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions whose title or messages hold some words, with the text around
// them: the full-text search of db.ts, whose own snippets are too short to
// tell one session from another.

import type Database from 'better-sqlite3';

export interface TextQuery {
  query: string;
  limit: number;
  /** Only these sessions; every one when left out. */
  sessionIds?: string[];
  titleOnly?: boolean;
}

export interface TextHit {
  id: string;
  inTitle: boolean;
  /** What is around the words in the messages; '' when they are only in the title. */
  text: string;
}

interface HitRow {
  id: string;
  titleAt: number;
  bodyAt: number;
  text: string;
}

const BEFORE = 120;
const LENGTH = 400;

// The hits are chosen first, in the order of the index: the texts, which may be
// megabytes, are read only for them.
const FIND = `
  WITH hits AS (
    SELECT search_map.rowid AS hit, search_map.id AS id, rank AS place
    FROM search_fts JOIN search_map ON search_fts.rowid = search_map.rowid
    WHERE search_map.type = 'session' AND search_fts MATCH ?
      AND (? IS NULL OR search_map.id IN (SELECT value FROM json_each(?)))
    ORDER BY rank LIMIT ?
  )
  SELECT hits.id AS id, instr(lower(title), lower(?)) AS titleAt, instr(lower(body), lower(?)) AS bodyAt,
    substr(body, max(1, instr(lower(body), lower(?)) - ${BEFORE}), ${LENGTH}) AS text
  FROM hits JOIN search_fts ON search_fts.rowid = hits.hit
  ORDER BY place`;

export function createSessionTextIndex(db: Pick<Database.Database, 'prepare'>): (query: TextQuery) => TextHit[] {
  const find = db.prepare<unknown[], HitRow>(FIND);
  return ({ query, limit, sessionIds, titleOnly = false }) => {
    const words = `"${query.replace(/"/g, '""')}"`;
    const scope = sessionIds ? JSON.stringify(sessionIds) : null;
    let rows: HitRow[];
    try {
      rows = find.all(titleOnly ? `title:${words}` : words, scope, scope, limit, query, query, query);
    } catch {
      return []; // a query the index cannot read
    }
    // SQLite lowers only plain letters: when it finds the words nowhere, they are in the messages, written otherwise.
    return rows.map(({ id, titleAt, bodyAt, text }) => ({ id, inTitle: titleAt > 0, text: bodyAt > 0 || titleAt === 0 ? text : '' }));
  };
}
