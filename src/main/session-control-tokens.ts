// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The secret each session's CLI sends to Axiboard's MCP server
// (session-control-mcp.js). It is all that says which session calls, so the
// database keeps only its hash, in the session's row. The hash moves with the
// row's launch data when the session's id changes (db.js, rekeySessionLaunch).

import crypto from 'crypto';

const TOKEN_BYTES = 32;
const TOKEN = /^[A-Za-z0-9_-]{43}$/; // that many bytes in base64url

function hashOf(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/** The two functions of db.js this module uses. */
export interface ControlTokenDb {
  setControlTokenHash(sessionId: string, hash: string): unknown;
  sessionIdForTokenHash(hash: string): string | null;
}

export interface ControlTokensOptions {
  db: ControlTokenDb;
  randomBytes?: (size: number) => Buffer;
}

export interface ControlTokens {
  issue(sessionId: string): string;
  resolve(token: unknown): string | null;
}

/** `db` is db.js: setControlTokenHash and sessionIdForTokenHash. */
export function createControlTokens({ db, randomBytes = crypto.randomBytes }: ControlTokensOptions): ControlTokens {
  /** A new token for a session. The one it had stops working. */
  function issue(sessionId: string): string {
    const token = randomBytes(TOKEN_BYTES).toString('base64url');
    db.setControlTokenHash(sessionId, hashOf(token));
    return token;
  }

  /** The id a token's session has now, or null when it is nobody's. */
  function resolve(token: unknown): string | null {
    if (typeof token !== 'string' || !TOKEN.test(token)) return null;
    return db.sessionIdForTokenHash(hashOf(token));
  }

  return { issue, resolve };
}
