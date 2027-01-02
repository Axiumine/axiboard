// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tables of each project in the database. Every change is a batch (shared/src/workboard/data/apply.ts) in one
// transaction, and the main process is the only one that writes, as for the boards (../store.ts).
//
// A table has a revision that grows at each batch, and each record the revision it changed in last: who has seen up to one
// asks for what came after it.
import type Database from 'better-sqlite3';
import { applyTable, type TableBatch } from '../../../../shared/src/workboard/data/apply';
import type { AgentTableChange, DeletedRecord, PageRequest, TableChangeAnswer, TablePage } from '../../../../shared/src/workboard/data/answers';
import { inverseOfTable } from '../../../../shared/src/workboard/data/inverse';
import { DATA_LIMITS, type TableDef } from '../../../../shared/src/workboard/data/model';
import type { TableChanges, TableOp } from '../../../../shared/src/workboard/data/ops';
import { checkDef } from '../../../../shared/src/workboard/data/schema';
import { KEPT_DAYS } from '../../../../shared/src/workboard/limits';
import type { Author } from '../../../../shared/src/workboard/types';
import { WorkboardError } from '../error';
import { USER } from '../store';
import * as history from './history';
import * as rows from './rows';
import { createWorkboardDataTables, defOf, rekeyTables, sweepTables, type TableRow } from './schema';

export interface TableStoreOptions {
  now?: () => Date;
  newId: () => string;
  /** Told after a change was made, outside its transaction. With no table, the list of them changed. */
  onChange?: (change: { projectId: string; tableId: string | null }) => void;
}

export interface TableRequest {
  projectId: string;
  tableId: string;
  ops: readonly TableOp[];
  by: Author;
  stale: 'refuse' | 'skip';
  /** What an agent did, in a line, for the list of what agents changed. */
  summary?: string;
}

export interface ImportedRecord {
  id: string;
  order?: string | undefined;
  values: Readonly<Record<string, unknown>>;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const fail = (message: string): never => {
  throw new WorkboardError(message);
};

export class TableStore {
  readonly #db: Database.Database;
  readonly #now: () => Date;
  readonly #newId: () => string;
  readonly #onChange: NonNullable<TableStoreOptions['onChange']>;

  constructor(database: Database.Database, { now = () => new Date(), newId, onChange = () => {} }: TableStoreOptions) {
    this.#db = database;
    this.#now = now;
    this.#newId = newId;
    this.#onChange = onChange;
    createWorkboardDataTables(database);
  }

  list(projectId: string): { id: string; name: string; count: number }[] {
    const found = this.#db.prepare<[string], TableRow>('SELECT * FROM workboard_tables WHERE projectId = ? AND deletedAt IS NULL ORDER BY position, createdAt').all(projectId);
    return found.map(({ id, name }) => ({ id, name, count: rows.countRecords(this.#db, id) }));
  }

  removed(projectId: string): { id: string; name: string; deletedAt: string }[] {
    return this.#db.prepare<[string], { id: string; name: string; deletedAt: string }>('SELECT id, name, deletedAt FROM workboard_tables WHERE projectId = ? AND deletedAt IS NOT NULL ORDER BY deletedAt DESC').all(projectId);
  }

  /** A new table, with its records when it comes from a file; all or nothing. */
  create(projectId: string, def: TableDef, records: readonly ImportedRecord[] = []): string {
    const wrong = checkDef(def);
    if (wrong) fail(wrong);
    if (this.list(projectId).length >= DATA_LIMITS.tables) fail(`A project has at most ${DATA_LIMITS.tables} tables.`);
    const id = `t${this.#newId()}`;
    this.#db.transaction(() => this.#insert(projectId, id, def, records)).immediate();
    this.#onChange({ projectId, tableId: null });
    return id;
  }

  remove(projectId: string, tableId: string): void {
    this.#row(projectId, tableId);
    this.#db.prepare<[string, string]>('UPDATE workboard_tables SET deletedAt = ? WHERE id = ?').run(this.#stamp(), tableId);
    this.#onChange({ projectId, tableId: null });
  }

  restore(projectId: string, tableId: string): void {
    const found = this.#db.prepare<[string, string]>('UPDATE workboard_tables SET deletedAt = NULL WHERE id = ? AND projectId = ?').run(tableId, projectId);
    if (found.changes === 0) fail('There is no such table any more.');
    this.#onChange({ projectId, tableId: null });
  }

  def(projectId: string, tableId: string): TableDef {
    return defOf(this.#row(projectId, tableId));
  }

  /** A page of a table, or what changed in it after a revision. */
  read(projectId: string, tableId: string, { offset, limit, since }: PageRequest = {}): TablePage {
    const row = this.#row(projectId, tableId);
    const found = since === undefined ? { records: rows.liveRecords(this.#db, tableId, { ...(offset !== undefined && { offset }), ...(limit !== undefined && { limit }) }), gone: [] } : rows.recordsSince(this.#db, tableId, since);
    return { id: tableId, def: defOf(row), rev: row.rev, total: rows.countRecords(this.#db, tableId), readOnly: false, ...found };
  }

  records(tableId: string) {
    return rows.liveRecords(this.#db, tableId);
  }

  change(request: TableRequest): TableChangeAnswer {
    if (request.ops.length > DATA_LIMITS.ops) fail(`At most ${DATA_LIMITS.ops} changes at once.`);
    return this.#change(request);
  }

  deleted(projectId: string, tableId: string): DeletedRecord[] {
    this.#row(projectId, tableId);
    return rows.deletedRecords(this.#db, tableId, DATA_LIMITS.ops);
  }

  agentChanges(projectId: string, tableId: string): AgentTableChange[] {
    this.#row(projectId, tableId);
    return history.agentChanges(this.#db, tableId);
  }

  removedBy(tableId: string, sessionId: string, since: Date): number {
    return history.removedBy(this.#db, tableId, sessionId, since);
  }

  /** Takes back what an agent changed, but for what was changed again after it. */
  revert(projectId: string, changeId: string, { asAuthor = false }: { asAuthor?: boolean } = {}): TableChangeAnswer {
    const row = history.changeRow(this.#db, projectId, changeId) ?? fail('This change is no longer kept.');
    if (row.revertedAt !== null) fail('This change was taken back already.');
    const noted = JSON.parse(row.changes) as TableChanges | history.WholeTable;
    if ('table' in noted) return this.#revertTable(projectId, row, noted);
    const by = asAuthor ? { session: row.sessionId, name: row.author } : USER;
    const ops = inverseOfTable(noted);
    const answer = this.#change({ projectId, tableId: row.tableId, ops, by, stale: 'skip', summary: `Took back: ${row.summary}` });
    if (answer.ok) history.markReverted(this.#db, changeId, this.#stamp());
    return answer;
  }

  /** Notes that an agent made or deleted a whole table; what it is taken back with. */
  noteTable(projectId: string, tableId: string, by: Author, { table, summary }: { table: history.WholeTable['table']; summary: string }): string {
    const id = `${history.TABLE_CHANGE}${this.#newId()}`;
    history.noteChange(this.#db, by, { id, tableId, projectId, at: this.#stamp(), summary, changes: { table, records: [] } });
    return id;
  }

  rekey(from: string, to: string): void {
    rekeyTables(this.#db, from, to);
  }

  sweep(): void {
    sweepTables(this.#db, new Date(this.#now().getTime() - KEPT_DAYS * DAY_MS).toISOString());
  }

  #revertTable(projectId: string, { id, tableId }: { id: string; tableId: string }, { table }: history.WholeTable): TableChangeAnswer {
    if (table === 'made') this.remove(projectId, tableId);
    else this.restore(projectId, tableId);
    history.markReverted(this.#db, id, this.#stamp());
    return { ok: true, rev: 0, undo: [], stale: [] };
  }

  #change(request: TableRequest): TableChangeAnswer {
    const answer = this.#db.transaction(() => this.#apply(request)).immediate();
    if (answer.ok) this.#onChange({ projectId: request.projectId, tableId: request.tableId });
    return answer;
  }

  #apply({ projectId, tableId, ops, by, stale, summary = '' }: TableRequest): TableChangeAnswer {
    const row = this.#row(projectId, tableId);
    const result = this.#run(row, { ops, stale, ...(by.session !== null && { by: by.name }) });
    if (!result.ok) return { ok: false, error: result.error, ...(result.stale && { stale: result.stale }) };
    const { changes } = result;
    if (!changes.def && changes.records.length === 0) return { ok: true, rev: row.rev, undo: [], stale: result.stale };
    const rev = this.#write(row, changes);
    const made = { ok: true as const, rev, undo: inverseOfTable(changes), stale: result.stale };
    if (by.session === null) return made;
    const changeId = `${history.TABLE_CHANGE}${this.#newId()}`;
    history.noteChange(this.#db, by, { id: changeId, tableId, projectId, at: this.#stamp(), summary, changes });
    return { ...made, changeId };
  }

  #run(row: TableRow, batch: TableBatch) {
    const { id } = row;
    const source = { def: defOf(row), read: (recordId: string) => rows.readRecord(this.#db, id, recordId), all: () => rows.liveRecords(this.#db, id), last: () => rows.lastOrder(this.#db, id), count: () => rows.countRecords(this.#db, id) };
    return applyTable(source, batch);
  }

  /** The new revision. */
  #write({ id, projectId, rev: had }: TableRow, { def, records }: TableChanges): number {
    const at = this.#stamp();
    const rev = had + 1;
    rows.writeRecords(this.#db, { tableId: id, projectId, rev, at }, records);
    this.#db.prepare<[number, string, string]>('UPDATE workboard_tables SET rev = ?, updatedAt = ? WHERE id = ?').run(rev, at, id);
    if (def) {
      const { name, ...rest } = def.after;
      this.#db.prepare<[string, string, string]>('UPDATE workboard_tables SET name = ?, def = ? WHERE id = ?').run(name, JSON.stringify(rest), id);
    }
    return rev;
  }

  #insert(projectId: string, id: string, { name, ...rest }: TableDef, records: readonly ImportedRecord[]): void {
    const at = this.#stamp();
    const last = this.#db.prepare<[string], { position: number | null }>('SELECT MAX(position) AS position FROM workboard_tables WHERE projectId = ?').get(projectId)?.position ?? -1;
    this.#db.prepare<[string, string, string, string, number, string, string]>('INSERT INTO workboard_tables (id, projectId, name, def, position, rev, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, 1, ?, ?)').run(id, projectId, name, JSON.stringify(rest), last + 1, at, at);
    if (records.length === 0) return;
    const ops = records.map((record): TableOp => ({ op: 'add', id: record.id, values: record.values, ...(record.order !== undefined && { order: record.order }) }));
    const row = this.#row(projectId, id);
    const result = this.#run(row, { ops, stale: 'refuse' });
    if (!result.ok) fail(result.error);
    else this.#write(row, result.changes);
  }

  #row(projectId: string, tableId: string): TableRow {
    return this.#db.prepare<[string, string], TableRow>('SELECT * FROM workboard_tables WHERE id = ? AND projectId = ? AND deletedAt IS NULL').get(tableId, projectId) ?? fail('There is no such table in this project.');
  }

  #stamp(): string {
    return this.#now().toISOString();
  }
}
