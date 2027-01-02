// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The squads of agents in the database. The app's own are not copied here: they are read from default-squads.json, so
// that a newer app brings its new ones and its new words. A row is a squad of the user's, or what they made of one of
// the app's: changed, or deleted. Restoring the defaults deletes those rows and leaves the user's.

import type Database from 'better-sqlite3';
import { isSquadMember, type AgentSquad, type SquadFields } from '../../../../shared/src/agent-squads';
import { squads as PACKED } from '../../../common/squads/default-squads.json';
import { createLinkTable, forgetLink } from '../repository/links';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS agent_squads (
    id TEXT PRIMARY KEY,
    state TEXT NOT NULL,
    name TEXT NOT NULL,
    purpose TEXT NOT NULL,
    how TEXT NOT NULL,
    members TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL
  );
`;

/** A squad of the app, or of a file. */
export type SquadEntry = SquadFields & { id: string };

interface Row extends Omit<SquadEntry, 'members'> {
  /** 'own' stays the user's even when a newer app brings one with the same id. */
  state: 'own' | 'changed' | 'deleted';
  members: string;
}

const NOTHING: SquadFields = { name: '', purpose: '', how: '', members: [] };

function squadOf({ id, state, name, purpose, how, members }: Row, isDefault: boolean): AgentSquad {
  return { id, origin: state === 'changed' && isDefault ? 'changed' : 'own', name, purpose, how, members: JSON.parse(members) as AgentSquad['members'] };
}

/** Whether two squads say the same, whatever else they carry. */
const isSameSquad = (a: SquadFields, b: SquadFields): boolean => {
  const said = ({ name, purpose, how, members }: SquadFields) => JSON.stringify([name, purpose, how, ...members.map((member) => (isSquadMember(member) ? ['squad', member.squad, member.part] : ['agent', member.agent, member.part]))]);
  return said(a) === said(b);
};

export class SquadStore {
  readonly #db: Database.Database;
  readonly #defaults: ReadonlyMap<string, SquadEntry>;
  readonly #now: () => number;

  constructor(db: Database.Database, { defaults = PACKED, now = Date.now }: { defaults?: readonly SquadEntry[]; now?: () => number } = {}) {
    db.exec(SCHEMA);
    createLinkTable(db);
    this.#db = db;
    this.#defaults = new Map(defaults.map((squad) => [squad.id, squad]));
    this.#now = now;
  }

  /** The app's as the user left them, in the order of the file, then the user's. */
  list(): AgentSquad[] {
    const rows = this.#rows();
    const byId = new Map(rows.map((row) => [row.id, row]));
    const packed = [...this.#defaults.values()].flatMap((squad): AgentSquad[] => {
      const row = byId.get(squad.id);
      if (!row) return [{ ...squad, origin: 'default' }];
      return row.state === 'changed' ? [squadOf(row, true)] : [];
    });
    // One changed or deleted that the app no longer has: what was changed stays, as the user's.
    const own = rows.filter(({ id, state }) => state === 'own' || (state === 'changed' && !this.#defaults.has(id)));
    return [...packed, ...own.map((row) => squadOf(row, false))];
  }

  get(id: string): AgentSquad | null {
    return this.list().find((squad) => squad.id === id) ?? null;
  }

  /** Every id that is taken, those of the app's that were deleted too. */
  ids(): string[] {
    return [...new Set([...this.#defaults.keys(), ...this.#rows().map(({ id }) => id)])];
  }

  /** How many of the app's are not as it brings them. */
  changedDefaults(): number {
    return this.#rows().filter(({ id, state }) => state !== 'own' && this.#defaults.has(id)).length;
  }

  /** Writes a squad. One of the app's that is as the app brings it leaves no row. */
  save(id: string, fields: SquadFields): void {
    const packed = this.#defaults.get(id);
    const isOwn = packed === undefined || this.#rows().some((row) => row.id === id && row.state === 'own');
    if (!isOwn && isSameSquad(packed, fields)) this.#delete(id);
    else this.#write(id, isOwn ? 'own' : 'changed', fields);
  }

  /** One of the app's leaves a row that says so. */
  remove(id: string): void {
    const squad = this.get(id);
    forgetLink(this.#db, 'squad', id);
    if (squad && squad.origin !== 'own') this.#write(id, 'deleted', NOTHING);
    else this.#delete(id);
  }

  /** The app's squad is back as it brings it. One of the user's stays as it is. */
  restore(id: string): void {
    this.#db.prepare<[string]>("DELETE FROM agent_squads WHERE id = ? AND state != 'own'").run(id);
  }

  restoreDefaults(): void {
    this.atOnce(() => {
      for (const id of this.#defaults.keys()) this.restore(id);
    });
  }

  /** All that `run` writes, or nothing. */
  atOnce<T>(run: () => T): T {
    return this.#db.transaction(run)();
  }

  #rows(): Row[] {
    return this.#db.prepare<[], Row>('SELECT id, state, name, purpose, how, members FROM agent_squads ORDER BY createdAt, rowid').all();
  }

  #delete(id: string): void {
    this.#db.prepare<[string]>('DELETE FROM agent_squads WHERE id = ?').run(id);
  }

  #write(id: string, state: Row['state'], { name, purpose, how, members }: SquadFields): void {
    const row = { id, state, name, purpose, how, members: JSON.stringify(members), at: this.#now() };
    this.#db
      .prepare<[typeof row]>(
        `INSERT INTO agent_squads (id, state, name, purpose, how, members, createdAt, updatedAt) VALUES (@id, @state, @name, @purpose, @how, @members, @at, @at)
         ON CONFLICT(id) DO UPDATE SET state = @state, name = @name, purpose = @purpose, how = @how, members = @members, updatedAt = @at`,
      )
      .run(row);
  }
}
