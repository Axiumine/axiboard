// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The apps outside Axiboard that may use its tools through a tunnel: what each
// one may do, in which projects, and the hash of its token. The token itself is
// shown once, when it is made: nothing here can give it back.

import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { isClientLevel, type ClientLevel, type ClientSpec, type ExternalClient } from '../../common/external-apps';

const TOKEN_BYTES = 32;
const TOKEN = /^axb_[A-Za-z0-9_-]{43}$/; // that many bytes in base64url
/** The last use is written at most this often. */
const USE_EVERY_MS = 60_000;

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS external_clients (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    tokenHash TEXT NOT NULL UNIQUE,
    level TEXT NOT NULL,
    readsContent INTEGER NOT NULL DEFAULT 0,
    everyProject INTEGER NOT NULL DEFAULT 0,
    createdAt INTEGER NOT NULL,
    lastUsedAt INTEGER
  );
  CREATE TABLE IF NOT EXISTS external_client_projects (
    clientId TEXT NOT NULL,
    projectId TEXT NOT NULL,
    PRIMARY KEY (clientId, projectId)
  );
`;

interface ClientRow {
  id: string;
  name: string;
  level: string;
  readsContent: number;
  everyProject: number;
  createdAt: number;
  lastUsedAt: number | null;
}

const COLUMNS = 'id, name, level, readsContent, everyProject, createdAt, lastUsedAt';

const hashOf = (token: string): string => crypto.createHash('sha256').update(token).digest('hex');

/** A level the app does not know, as one of a later version, is the least. */
const levelOf = (saved: string): ClientLevel => (isClientLevel(saved) ? saved : 'read');

function prepareAll(db: Database.Database) {
  return {
    list: db.prepare<[], ClientRow>(`SELECT ${COLUMNS} FROM external_clients ORDER BY createdAt, id`),
    get: db.prepare<[string], ClientRow>(`SELECT ${COLUMNS} FROM external_clients WHERE id = ?`),
    byHash: db.prepare<[string], ClientRow>(`SELECT ${COLUMNS} FROM external_clients WHERE tokenHash = ?`),
    projects: db.prepare<[string], { projectId: string }>('SELECT projectId FROM external_client_projects WHERE clientId = ? ORDER BY projectId'),
    insert: db.prepare<[Record<string, unknown>]>(`
      INSERT INTO external_clients (id, name, tokenHash, level, readsContent, everyProject, createdAt)
      VALUES (@id, @name, @tokenHash, @level, @readsContent, @everyProject, @createdAt)
    `),
    change: db.prepare<[Record<string, unknown>]>(`
      UPDATE external_clients SET name = @name, level = @level, readsContent = @readsContent, everyProject = @everyProject WHERE id = @id
    `),
    renew: db.prepare<[string, string]>('UPDATE external_clients SET tokenHash = ? WHERE id = ?'),
    used: db.prepare<[number, string]>('UPDATE external_clients SET lastUsedAt = ? WHERE id = ?'),
    remove: db.prepare<[string]>('DELETE FROM external_clients WHERE id = ?'),
    dropProjects: db.prepare<[string]>('DELETE FROM external_client_projects WHERE clientId = ?'),
    addProject: db.prepare<[string, string]>('INSERT OR IGNORE INTO external_client_projects (clientId, projectId) VALUES (?, ?)'),
  };
}

export interface ClientStoreOptions {
  /** A client was added, changed, used or removed. */
  changed?: () => void;
  now?: () => number;
  randomBytes?: (size: number) => Buffer;
}

export class ExternalClients {
  private readonly db: Database.Database;
  private readonly stmts: ReturnType<typeof prepareAll>;
  private readonly options: Required<ClientStoreOptions>;

  constructor(db: Database.Database, { changed = () => {}, now = Date.now, randomBytes = crypto.randomBytes }: ClientStoreOptions = {}) {
    db.exec(SCHEMA);
    this.db = db;
    this.stmts = prepareAll(db);
    this.options = { changed, now, randomBytes };
  }

  list(): ExternalClient[] {
    return this.stmts.list.all().map((row) => this.clientOf(row));
  }

  get(id: string): ExternalClient | null {
    const row = this.stmts.get.get(id);
    return row ? this.clientOf(row) : null;
  }

  /** A new client, and its token: the only time it is there to be read. */
  add(spec: ClientSpec): { client: ExternalClient; token: string } {
    const { now } = this.options;
    const token = this.newToken();
    const id = crypto.randomUUID();
    const createdAt = now(); // once: the client answered is the one listed
    this.db.transaction(() => {
      this.stmts.insert.run({ ...columnsOf(spec), id, tokenHash: hashOf(token), createdAt });
      this.setProjects(id, spec);
    })();
    this.options.changed();
    return { client: { ...spec, id, createdAt, lastUsedAt: null }, token };
  }

  /** false when there is no such client any more. */
  change(id: string, spec: ClientSpec): boolean {
    const found = this.db.transaction(() => {
      const { changes } = this.stmts.change.run({ ...columnsOf(spec), id });
      if (changes > 0) this.setProjects(id, spec);
      return changes > 0;
    })();
    if (found) this.options.changed();
    return found;
  }

  /** A new token: the one it had stops working. null when there is no such client. */
  renew(id: string): string | null {
    const token = this.newToken();
    if (this.stmts.renew.run(hashOf(token), id).changes === 0) return null;
    this.options.changed();
    return token;
  }

  remove(id: string): boolean {
    const found = this.db.transaction(() => {
      this.stmts.dropProjects.run(id);
      return this.stmts.remove.run(id).changes > 0;
    })();
    if (found) this.options.changed();
    return found;
  }

  /** The client a token is of, which has used it now, or null when it is nobody's. */
  withToken(token: unknown): ExternalClient | null {
    if (typeof token !== 'string' || !TOKEN.test(token)) return null;
    const row = this.stmts.byHash.get(hashOf(token));
    if (!row) return null;
    const at = this.options.now();
    if (row.lastUsedAt === null || at - row.lastUsedAt >= USE_EVERY_MS) {
      this.stmts.used.run(at, row.id);
      this.options.changed();
    }
    return this.clientOf(row);
  }

  private newToken(): string {
    return `axb_${this.options.randomBytes(TOKEN_BYTES).toString('base64url')}`;
  }

  /** The projects chosen one by one; none are kept for a client that has them all. */
  private setProjects(id: string, { everyProject, projectIds }: ClientSpec): void {
    this.stmts.dropProjects.run(id);
    if (everyProject) return;
    for (const projectId of projectIds) this.stmts.addProject.run(id, projectId);
  }

  private clientOf({ level, readsContent, everyProject, ...row }: ClientRow): ExternalClient {
    return {
      ...row,
      level: levelOf(level),
      readsContent: readsContent === 1,
      everyProject: everyProject === 1,
      projectIds: this.stmts.projects.all(row.id).map(({ projectId }) => projectId),
    };
  }
}

const columnsOf = ({ name, level, readsContent, everyProject }: ClientSpec) => ({ name, level, readsContent: Number(readsContent), everyProject: Number(everyProject) });

/** A project is deleted: no client has it any more. The table is made here too, as the project may go before any client is made. */
export function forgetClientProjects(db: Database.Database, projectId: string): void {
  db.exec(SCHEMA);
  db.prepare('DELETE FROM external_client_projects WHERE projectId = ?').run(projectId);
}
