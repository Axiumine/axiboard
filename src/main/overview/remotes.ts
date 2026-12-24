// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The remote the user chose for a repository that has several on one service, such as a fork's `origin` and `upstream`. It is
// in the database, one for the Git tab of every window, the phones and the Overview: forge-answers.ts gives it to what
// names no remote. A repository without a choice is read from its usual remote.
import type Database from 'better-sqlite3';
import type { ChosenRemote, ForgeName } from '../../../shared/src/remote/dto-overview';

const TABLE = `
  CREATE TABLE IF NOT EXISTS chosen_remotes (
    projectId TEXT NOT NULL,
    service TEXT NOT NULL,
    path TEXT NOT NULL,
    remote TEXT NOT NULL,
    PRIMARY KEY (projectId, service, path)
  );`;

export class ChosenRemotes {
  readonly #db: Database.Database;

  constructor(database: Database.Database) {
    this.#db = database;
    database.exec(TABLE);
  }

  of(projectId: string, service: ForgeName, path: string): string | null {
    return this.#db.prepare<[string, string, string], { remote: string }>('SELECT remote FROM chosen_remotes WHERE projectId = ? AND service = ? AND path = ?').get(projectId, service, path)?.remote ?? null;
  }

  /** Those of a project, or of all of them. */
  list(projectId: string | null = null): ChosenRemote[] {
    return this.#db.prepare<[string | null], ChosenRemote>('SELECT projectId, service, path, remote FROM chosen_remotes WHERE projectId = COALESCE(?, projectId) ORDER BY projectId, service, path').all(projectId);
  }

  /** Keeps a choice; with `isOld`, one made before the database had them, only where there is none. True when that changes something. */
  choose({ projectId, service, path, remote }: ChosenRemote, { isOld = false }: { isOld?: boolean } = {}): boolean {
    const known = this.of(projectId, service, path);
    if (known === remote || (isOld && known !== null)) return false;
    this.#db.prepare<[string, string, string, string]>('INSERT OR REPLACE INTO chosen_remotes (projectId, service, path, remote) VALUES (?, ?, ?, ?)').run(projectId, service, path, remote);
    return true;
  }

  /** What goes with a project that is deleted. */
  forget(projectId: string): void {
    this.#db.prepare<[string]>('DELETE FROM chosen_remotes WHERE projectId = ?').run(projectId);
  }
}
