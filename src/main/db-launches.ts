// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who started each session, its squad and token, and the project and track it is filed in (db.ts).

import type Database from 'better-sqlite3';
import type { Statements } from './db-statements';
import type { SessionLaunchInput } from './db-types';

export function launchStore(db: Database.Database, stmts: Statements, rekeyScheduleSession: (fromId: string, toId: string) => void) {
  function setSessionLaunch(sessionId: string, { launchedBy, squadId, squadName }: SessionLaunchInput = {}): void {
    stmts.launchSet.run(sessionId, launchedBy || null, squadId || null, squadName || null);
  }

  // A session whose id changes (codex learns its real id late; claude forks or
  // accepts a plan) keeps who launched it, a schedule too, its squad and its token, and the
  // sessions it launched keep pointing at it. The values move, never copy, so a
  // token hash is on one row only.
  const rekeySessionLaunchTx = db.transaction((fromId: string, toId: string) => {
    rekeyScheduleSession(fromId, toId);
    const row = stmts.get.get(fromId);
    if (row && (row.launchedBy || row.squadId || row.squadName || row.controlTokenHash)) {
      stmts.launchMove.run(toId, row.launchedBy, row.squadId, row.squadName, row.controlTokenHash);
      stmts.launchClear.run(fromId);
    }
    stmts.launchChildrenRekey.run(toId, fromId);
  });

  function rekeySessionLaunch(fromId: string, toId: string): void {
    if (fromId === toId) return;
    // It reads before it writes, so it takes its turn to write first: else the indexing worker's write would refuse it.
    rekeySessionLaunchTx.immediate(fromId, toId);
  }

  function countLaunchedBy(sessionId: string): number {
    return stmts.launchCount.all(sessionId).reduce((count, row) => count + row.n, 0);
  }

  function squadMembers(squadId: string): Array<{ sessionId: string; squadName: string | null; launchedBy: string | null }> {
    return stmts.squadMembers.all(squadId);
  }

  return { setSessionLaunch, rekeySessionLaunch, countLaunchedBy, squadMembers };
}

export function tokenStore(stmts: Statements) {
  function setControlTokenHash(sessionId: string, hash: string | null | undefined): void {
    stmts.tokenHashSet.run(sessionId, hash || null);
  }

  /** The session a token hash belongs to, or null. An empty hash belongs to nobody. */
  function sessionIdForTokenHash(hash: string | null | undefined): string | null {
    if (!hash) return null;
    return stmts.tokenHashOwner.get(hash)?.sessionId || null;
  }

  /** One token stops working, whatever its session's id is by now. */
  function clearControlTokenHash(hash: string | null | undefined): void {
    if (hash) stmts.tokenHashClear.run(hash);
  }

  /** Every token stops working, until its session gets a new one. */
  function clearControlTokenHashes(): void {
    stmts.tokenHashClearAll.run();
  }

  /** Whether an OpenCode session has Axiboard's instructions (opencode-tools.js). Only this column is written. */
  function setOpencodeText(sessionId: string, written: unknown): void {
    if (written) stmts.opencodeTextSet.run(sessionId);
    else stmts.opencodeTextClear.run(sessionId);
  }

  return { setControlTokenHash, sessionIdForTokenHash, clearControlTokenHash, clearControlTokenHashes, setOpencodeText };
}

export function assignmentStore(stmts: Statements) {
  function setSessionAssignment(sessionId: string, projectId?: string | null, trackId?: string | null): void {
    stmts.assignmentSet.run(sessionId, projectId || null, trackId || null);
  }

  // A fork inherits its parent's project and track.
  function copySessionAssignment(fromId: string, toId: string): boolean {
    const row = stmts.get.get(fromId);
    if (!row || (!row.projectId && !row.trackId)) return false;
    stmts.assignmentSet.run(toId, row.projectId || null, row.trackId || null);
    return true;
  }

  // A Codex session runs under a temporary id until its transcript appears; the
  // assignment recorded at launch has to follow it to the real id.
  function moveSessionAssignment(fromId: string, toId: string): boolean {
    const copied = copySessionAssignment(fromId, toId);
    if (copied) stmts.assignmentSet.run(fromId, null, null);
    return copied;
  }

  return { setSessionAssignment, copySessionAssignment, moveSessionAssignment };
}
