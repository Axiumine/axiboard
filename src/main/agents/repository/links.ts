// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which agent or squad of this computer follows which file of a repository, and how the two were when they last met: so
// that a change of name makes no double, and who changed is known. An agent follows one repository only. It is written by
// an import and by a write, both of them the user's.

import type Database from 'better-sqlite3';
import type { RepositoryItemKind } from '../../../common/ipc/agents-repository-api';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS agent_repository_links (
    kind TEXT NOT NULL,
    localId TEXT NOT NULL,
    repository TEXT NOT NULL,
    fileId TEXT NOT NULL,
    fileHash TEXT NOT NULL,
    localHash TEXT NOT NULL,
    PRIMARY KEY (kind, localId),
    UNIQUE (repository, kind, fileId)
  );
`;

export interface RepositoryLink {
  kind: RepositoryItemKind;
  /** The id of the profile, or of the squad. */
  localId: string;
  /** Its key (repository-key.ts). */
  repository: string;
  /** What the repository calls it. */
  fileId: string;
  /** What the file and the agent said then (layout.ts, hashOf). */
  fileHash: string;
  localHash: string;
}

const SELECT = 'SELECT kind, localId, repository, fileId, fileHash, localHash FROM agent_repository_links';

/** Made when missing, by the stores of the agents and of the squads, which clean it. */
export function createLinkTable(db: Database.Database): void {
  db.exec(SCHEMA);
}

/** An agent or a squad that is deleted follows nothing. Its files stay in the repository. */
export function forgetLink(db: Database.Database, kind: RepositoryItemKind, localId: string): void {
  db.prepare<[string, string]>('DELETE FROM agent_repository_links WHERE kind = ? AND localId = ?').run(kind, localId);
}

export class RepositoryLinks {
  readonly #db: Database.Database;

  constructor(db: Database.Database) {
    createLinkTable(db);
    this.#db = db;
  }

  of(kind: RepositoryItemKind, localId: string): RepositoryLink | null {
    return this.#db.prepare<[string, string], RepositoryLink>(`${SELECT} WHERE kind = ? AND localId = ?`).get(kind, localId) ?? null;
  }

  /** Those who follow a repository. */
  in(repository: string): RepositoryLink[] {
    return this.#db.prepare<[string], RepositoryLink>(`${SELECT} WHERE repository = ? ORDER BY kind, fileId`).all(repository);
  }

  /** In the place of what it followed before, and of who followed the same file. */
  save(link: RepositoryLink): void {
    this.#db.transaction(() => {
      this.#db.prepare<[RepositoryLink]>('DELETE FROM agent_repository_links WHERE kind = @kind AND (localId = @localId OR (repository = @repository AND fileId = @fileId))').run(link);
      this.#db.prepare<[RepositoryLink]>('INSERT INTO agent_repository_links (kind, localId, repository, fileId, fileHash, localHash) VALUES (@kind, @localId, @repository, @fileId, @fileHash, @localHash)').run(link);
    })();
  }

  forget(kind: RepositoryItemKind, localId: string): void {
    forgetLink(this.#db, kind, localId);
  }
}
