// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What sessions made and where they come from, as the activity and the agents have it, for the map of the sessions.

import path from 'node:path';
import type Database from 'better-sqlite3';
import type { MapThing, SessionMapAnswer } from '../../../shared/src/session-map/types';
import { WRITES } from '../activity/targets';

/** How many files of one session are on the map: one that wrote hundreds would hide the others. */
const FILES_EACH = 5;
/** The folders of what is thrown away. */
// eslint-disable-next-line sonarjs/publicly-writable-directories -- they are left out of what is read, and nothing is written there
const TEMPORARY = ['/tmp/%', '/private/tmp/%', '/var/folders/%', '/private/var/folders/%', '%\\AppData\\Local\\Temp\\%'];

const among = (values: ReadonlySet<string>): string => [...values].map((value) => `'${value}'`).join(', ');

/** The files each session wrote last, the newest first, with how many it wrote. */
const FILES = `
  SELECT sessionId, target, times, at, files FROM (
    SELECT sessionId, target, COUNT(*) AS times, MAX(at) AS at,
      COUNT(*) OVER (PARTITION BY sessionId) AS files,
      ROW_NUMBER() OVER (PARTITION BY sessionId ORDER BY MAX(at) DESC, target) AS place
    FROM activity_actions
    WHERE sessionId IN (SELECT value FROM json_each(?)) AND tool IN (${among(WRITES)}) AND state <> 'error' AND target <> ''
      AND ${TEMPORARY.map((folder) => `target NOT LIKE '${folder}'`).join(' AND ')}
    GROUP BY sessionId, target
  ) WHERE place <= ${FILES_EACH} ORDER BY sessionId, place`;

interface FileRow {
  sessionId: string;
  target: string;
  times: number;
  at: string;
  files: number;
}

const DOCUMENT = /\.(?:md|mdx|markdown)$/i;
const nameOf = (target: string): string => path.posix.basename(target.replaceAll('\\', '/'));
const counted = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`;

/** The files of `sessionIds`, and a card for those that are left out of a session with many. */
export function filesMade(db: Database.Database, sessionIds: readonly string[]): MapThing[] {
  const rows = db.prepare<[string], FileRow>(FILES).all(JSON.stringify(sessionIds));
  const more = new Map<string, MapThing>();
  const files = rows.map(({ sessionId, target, times, at, files: all }): MapThing => {
    const left = all - FILES_EACH;
    if (left > 0) more.set(sessionId, { id: `${sessionId}:more`, sessionId, kind: 'more', name: counted(left, 'more file'), place: '', note: 'Written by the session', at: null });
    return { id: `${sessionId}:${target}`, sessionId, kind: DOCUMENT.test(target) ? 'document' : 'file', name: nameOf(target), place: target, note: counted(times, 'change'), at: Date.parse(at) };
  });
  return [...files, ...more.values()];
}

interface FromRow {
  sessionId: string;
  fromSessionId: string;
  link: SessionMapAnswer['from'][string]['link'];
}

/** A session that Ask opened continues nothing: it was asked from the other one. The link that was made last counts. */
const FROM = `
  SELECT h.sessionId, h.fromSessionId, CASE l.how WHEN 'asked' THEN 'asked' ELSE 'continued' END AS link FROM session_handoffs h LEFT JOIN agent_profile_sessions l ON l.sessionId = h.sessionId
  UNION ALL
  SELECT sessionId, fromSessionId, CASE how WHEN 'asked' THEN 'asked' ELSE 'started' END FROM agent_profile_sessions WHERE fromSessionId IS NOT NULL`;

/** What each session came from, of those that came from another. */
export function cameFrom(db: Database.Database): SessionMapAnswer['from'] {
  const rows = db.prepare<[], FromRow>(FROM).all();
  return Object.fromEntries(rows.map(({ sessionId, fromSessionId, link }) => [sessionId, { sessionId: fromSessionId, link }]));
}

/** The model each session used last. */
export function modelsOf(db: Database.Database, sessionIds: readonly string[]): Record<string, string> {
  const query = 'SELECT sessionId, model FROM activity_usage WHERE sessionId IN (SELECT value FROM json_each(?)) ORDER BY day';
  const rows = db.prepare<[string], { sessionId: string; model: string }>(query).all(JSON.stringify(sessionIds));
  return Object.fromEntries(rows.map(({ sessionId, model }) => [sessionId, model]));
}

/** The titles the activity still has of these sessions. */
export function titlesOf(db: Database.Database, sessionIds: readonly string[]): Record<string, string> {
  const query = "SELECT sessionId, title FROM activity_sessions WHERE COALESCE(title, '') <> '' AND sessionId IN (SELECT value FROM json_each(?))";
  const rows = db.prepare<[string], { sessionId: string; title: string }>(query).all(JSON.stringify(sessionIds));
  return Object.fromEntries(rows.map(({ sessionId, title }) => [sessionId, title]));
}
