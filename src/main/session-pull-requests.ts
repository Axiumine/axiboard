// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which pull requests each session is linked to. Claude Code writes in the
// transcript the ones a session made, pushed to or merged, and not the ones it
// only read: the indexing worker keeps them here as it reads a transcript. The
// user links others from a session's menu, which is the only way for Codex and
// OpenCode. One the user took away stays here as such: the transcript, read
// again, does not bring it back.
import type Database from 'better-sqlite3';
import type { PullRequestState, SessionPullRequest } from '../../shared/src/session-next-step';
import { fieldOf, isList } from '../common/unknown-values';
import type { SessionCacheDb } from './session-cache';

// `state` is OPEN, CLOSED, MERGED, or GONE for one that GitHub does not show to this account.
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS session_pull_requests (
    sessionId TEXT NOT NULL,
    url TEXT NOT NULL,
    linkedAt TEXT NOT NULL,
    isRemoved INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (sessionId, url)
  );
  CREATE TABLE IF NOT EXISTS session_pull_request_states (
    url TEXT PRIMARY KEY,
    state TEXT NOT NULL,
    title TEXT NOT NULL,
    isDraft INTEGER NOT NULL,
    review TEXT,
    checks TEXT,
    readAt INTEGER NOT NULL
  );`;

/** Where a pull request is. */
export interface PullRequestPlace {
  url: string;
  host: string;
  owner: string;
  repo: string;
  number: number;
}

/** What GitHub says of one, as it is kept. */
export interface PullRequestReading {
  state: PullRequestState | 'GONE';
  title: string;
  isDraft: boolean;
  review: string | null;
  checks: string | null;
}

/** One whose state may have changed, with the last sign of life of the sessions linked to it. */
export interface PullRequestToRead extends PullRequestPlace {
  readAt: number | null;
  activeAt: number;
}

interface LinkRow {
  sessionId: string;
  url: string;
  state: PullRequestReading['state'] | null;
  title: string | null;
  isDraft: number | null;
  review: string | null;
  checks: string | null;
  readAt: number | null;
}

/** The start of the path of each of its pages: the owner, the repository, the number. */
const PULL_REQUEST = /^\/([\w.-]+)\/([\w.-]+)\/pull\/(\d{1,9})(?:\/|$)/;

/** The place a pull request's address names, whichever of its pages it is; null for any other text. */
export function pullRequestAt(text: string): PullRequestPlace | null {
  const address = URL.parse(text.trim());
  if (address?.protocol !== 'https:') return null;
  const { host, pathname } = address;
  const [, owner, repo, digits] = PULL_REQUEST.exec(pathname) ?? [];
  if (!owner || !repo || !digits) return null;
  return { url: `https://${host}/${owner}/${repo}/pull/${digits}`, host, owner, repo, number: Number(digits) };
}

function prepareAll(db: Database.Database) {
  return {
    note: db.prepare<[string, string, string]>('INSERT OR IGNORE INTO session_pull_requests (sessionId, url, linkedAt) VALUES (?, ?, ?)'),
    link: db.prepare<[string, string, string]>(`
      INSERT INTO session_pull_requests (sessionId, url, linkedAt) VALUES (?, ?, ?) ON CONFLICT (sessionId, url) DO UPDATE SET isRemoved = 0`),
    unlink: db.prepare<[string, string]>('UPDATE session_pull_requests SET isRemoved = 1 WHERE sessionId = ? AND url = ?'),
    forget: db.prepare<[string]>('DELETE FROM session_pull_requests WHERE sessionId = ?'),
    forgetStates: db.prepare<[]>('DELETE FROM session_pull_request_states WHERE url NOT IN (SELECT url FROM session_pull_requests)'),
    rekey: db.prepare<[string, string]>('UPDATE OR IGNORE session_pull_requests SET sessionId = ? WHERE sessionId = ?'),
    all: db.prepare<[], LinkRow>(`
      SELECT l.sessionId, l.url, s.state, s.title, s.isDraft, s.review, s.checks, s.readAt
      FROM session_pull_requests l LEFT JOIN session_pull_request_states s ON s.url = l.url
      WHERE l.isRemoved = 0 ORDER BY l.linkedAt, l.rowid`),
    save: db.prepare<[Record<string, unknown>]>(`
      INSERT OR REPLACE INTO session_pull_request_states (url, state, title, isDraft, review, checks, readAt)
      VALUES (@url, @state, @title, @isDraft, @review, @checks, @readAt)`),
  };
}

function pullRequestOf({ url, state, title, isDraft, review, checks, readAt }: LinkRow): SessionPullRequest[] {
  const place = pullRequestAt(url);
  if (!place) return [];
  const isKnown = state !== null && state !== 'GONE' && readAt !== null;
  return [
    {
      url,
      repo: `${place.owner}/${place.repo}`,
      number: place.number,
      title: title ?? '',
      isDraft: isDraft === 1,
      review,
      checks,
      ...(isKnown && { state, readAt }),
    },
  ];
}

export class SessionPullRequests {
  readonly #db: Database.Database;
  readonly #stmts: ReturnType<typeof prepareAll>;

  constructor(db: Database.Database) {
    db.exec(SCHEMA);
    this.#db = db;
    this.#stmts = prepareAll(db);
  }

  /** What a transcript says. One already there, or taken away by the user, stays as it is. */
  note(sessionId: string, addresses: readonly unknown[]): void {
    for (const address of addresses) {
      const place = typeof address === 'string' ? pullRequestAt(address) : null;
      if (place) this.#stmts.note.run(sessionId, place.url, new Date().toISOString());
    }
  }

  link(sessionId: string, url: string): void {
    this.#stmts.link.run(sessionId, url, new Date().toISOString());
  }

  unlink(sessionId: string, url: string): void {
    this.#stmts.unlink.run(sessionId, url);
  }

  /** The sessions of a project that is deleted: what GitHub said of their pull requests goes too. */
  forget(sessionIds: readonly string[]): void {
    for (const sessionId of sessionIds) this.#stmts.forget.run(sessionId);
    this.#stmts.forgetStates.run();
  }

  /** A new session got its real id. */
  rekey(oldId: string, newId: string): void {
    this.#stmts.rekey.run(newId, oldId);
  }

  /** The pull requests of every session, the oldest link first. */
  all(): Record<string, SessionPullRequest[]> {
    const bySession = new Map<string, SessionPullRequest[]>();
    for (const row of this.#stmts.all.all()) {
      const found = pullRequestOf(row);
      if (found.length) bySession.set(row.sessionId, [...(bySession.get(row.sessionId) ?? []), ...found]);
    }
    return Object.fromEntries(bySession);
  }

  save(url: string, { isDraft, ...reading }: PullRequestReading, readAt: number): void {
    this.#stmts.save.run({ url, ...reading, isDraft: isDraft ? 1 : 0, readAt });
  }

  /** The open ones and those not read yet, of the sessions that are not archived; `withClosed`: also those that may be opened, or seen, again. */
  toRead({ withClosed = false }: { withClosed?: boolean } = {}): PullRequestToRead[] {
    // The lists' tables are db.ts's: they are there by the time this is asked.
    const rows = this.#db
      .prepare<[], { url: string; readAt: number | null; activeAt: string | null }>(
        `
      SELECT l.url, s.readAt, MAX(c.modified) AS activeAt
      FROM session_pull_requests l LEFT JOIN session_pull_request_states s ON s.url = l.url
        LEFT JOIN session_cache c ON c.sessionId = l.sessionId LEFT JOIN session_meta m ON m.sessionId = l.sessionId
      WHERE l.isRemoved = 0 AND COALESCE(m.archived, 0) = 0 AND (s.state IS NULL OR s.state = 'OPEN' ${withClosed ? "OR s.state IN ('CLOSED', 'GONE')" : ''})
      GROUP BY l.url ORDER BY activeAt DESC`,
      )
      .all();
    return rows.flatMap(({ url, readAt, activeAt }) => {
      const place = pullRequestAt(url);
      return place ? [{ ...place, readAt, activeAt: Date.parse(activeAt ?? '') || 0 }] : [];
    });
  }
}

/** The database of the lists, which also keeps the pull requests of each transcript that is read. */
export function keepingPullRequests(db: SessionCacheDb, links: SessionPullRequests): SessionCacheDb {
  return {
    ...db,
    upsertCachedSessions(sessions): void {
      db.upsertCachedSessions(sessions);
      // Of Claude's reader only (harnesses/claude.ts): it is no column of the lists.
      for (const session of sessions) {
        const found = fieldOf(session, 'pullRequests');
        if (isList(found)) links.note(session.sessionId, found);
      }
    },
  };
}
