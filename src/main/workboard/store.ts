// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The boards of each project's Workboard in the database. Every change is a batch (shared/src/workboard/ops.ts) in one
// transaction, and the main process is the only one that writes: the windows, the paired devices and the agents that change
// a board at once all keep their change, or hear which element somebody else changed meanwhile.
//
// A board has a revision that grows at each batch, and each element the revision it changed in last: who has seen up to one
// asks for what came after it.
import type Database from 'better-sqlite3';
import { KEPT_DAYS, LIMITS } from '../../../shared/src/workboard/limits';
import { applyBatch, inverseOf, type BoardChange, type BoardOp, type Kept } from '../../../shared/src/workboard/ops';
import type { Author, BoardElement, BoardInfo, Paper } from '../../../shared/src/workboard/types';
import type { AgentChange, BoardAnswer, BoardDelta, ChangeAnswer, DeletedElement } from '../../../shared/src/workboard/answers';
import { createWorkboardTables, sweepWorkboards, type BoardRow, type ChangeRow, type ElementRow } from './schema';

export interface WorkboardStoreOptions {
  now?: () => Date;
  newId: () => string;
  /** Told after a change was made, outside its transaction. */
  onChange?: (change: { projectId: string; boardId: string | null; rev: number }) => void;
}

export interface BatchRequest {
  projectId: string;
  boardId: string;
  ops: readonly BoardOp[];
  by: Author;
  /** See ops.ts: an agent is refused, a page goes on with what nobody else touched. */
  stale: 'refuse' | 'skip';
  /** What an agent did, in a line, for the list of what agents changed. */
  summary?: string;
}

export const USER: Author = { session: null, name: '' };
const FIRST_NAME = 'Board';
const PAPERS: readonly Paper[] = ['dots', 'grid', 'plain'];
const DAY_MS = 24 * 60 * 60 * 1000;
/** The batches of agents that the list shows. */
const SHOWN_CHANGES = 100;

/** A request that cannot be done: the message is for who asked. */
export class WorkboardError extends Error {}
const fail = (message: string): never => {
  throw new WorkboardError(message);
};

const isPaper = (value: unknown): value is Paper => PAPERS.some((paper) => paper === value);
const parsed = (body: string): BoardElement => JSON.parse(body) as BoardElement;
const keptOf = ({ body, deletedAt }: ElementRow): Kept => ({ element: parsed(body), isDeleted: deletedAt !== null });

/** A name in one line; `or` when nothing is left of it. */
function nameOf(value: unknown, or: string): string {
  const name = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 120) : '';
  return name || or;
}

export class WorkboardStore {
  readonly #db: Database.Database;
  readonly #now: () => Date;
  readonly #newId: () => string;
  readonly #onChange: NonNullable<WorkboardStoreOptions['onChange']>;

  constructor(database: Database.Database, { now = () => new Date(), newId, onChange = () => {} }: WorkboardStoreOptions) {
    this.#db = database;
    this.#now = now;
    this.#newId = newId;
    this.#onChange = onChange;
    createWorkboardTables(database);
  }

  /** The boards of a project, in their order. Asked for the first time, it gets one. */
  boards(projectId: string): BoardInfo[] {
    const rows = this.#rows(projectId);
    return (rows.length > 0 ? rows : [this.#insert(projectId, FIRST_NAME, 'dots')]).map((row) => this.#info(row));
  }

  /** The boards there are, with none made for who only looks. */
  existing(projectId: string): BoardInfo[] {
    return this.#rows(projectId).map((row) => this.#info(row));
  }

  create(projectId: string, name: unknown): BoardInfo {
    if (this.#rows(projectId).length >= LIMITS.boards) fail(`A project has at most ${LIMITS.boards} boards.`);
    const row = this.#insert(projectId, nameOf(name, FIRST_NAME), 'dots');
    this.#tell(row);
    return this.#info(row);
  }

  update(projectId: string, boardId: string, { name, paper }: { name?: unknown; paper?: unknown }): BoardInfo {
    const row = this.#board(projectId, boardId);
    const next = { ...row, name: name === undefined ? row.name : nameOf(name, row.name), paper: isPaper(paper) ? paper : row.paper, updatedAt: this.#stamp() };
    this.#db.prepare<[string, string, string, string]>('UPDATE workboards SET name = ?, paper = ?, updatedAt = ? WHERE id = ?').run(next.name, next.paper, next.updatedAt, boardId);
    this.#tell(next);
    return this.#info(next);
  }

  /** Takes a board away; it can be had back for a while. */
  remove(projectId: string, boardId: string): void {
    const row = this.#board(projectId, boardId);
    this.#db.prepare<[string, string]>('UPDATE workboards SET deletedAt = ? WHERE id = ?').run(this.#stamp(), boardId);
    this.#tell(row);
  }

  restore(projectId: string, boardId: string): BoardInfo {
    const row = this.#db.prepare<[string, string], BoardRow>('SELECT * FROM workboards WHERE id = ? AND projectId = ?').get(boardId, projectId) ?? fail('There is no such board any more.');
    this.#db.prepare<[string]>('UPDATE workboards SET deletedAt = NULL WHERE id = ?').run(boardId);
    this.#tell(row);
    return this.#info(row);
  }

  removedBoards(projectId: string): { id: string; name: string; deletedAt: string }[] {
    return this.#db.prepare<[string], { id: string; name: string; deletedAt: string }>('SELECT id, name, deletedAt FROM workboards WHERE projectId = ? AND deletedAt IS NOT NULL ORDER BY deletedAt DESC').all(projectId);
  }

  /** A board with all that is on it. */
  read(projectId: string, boardId: string): BoardAnswer {
    const row = this.#board(projectId, boardId);
    const elements = this.#db.prepare<[string], ElementRow>('SELECT id, body, rev, deletedAt FROM workboard_elements WHERE boardId = ? AND deletedAt IS NULL').all(boardId);
    return { board: this.#info(row, elements.length), elements: elements.map(({ body }) => parsed(body)) };
  }

  /** What changed on a board after a revision. */
  since(projectId: string, boardId: string, rev: number): BoardDelta {
    const row = this.#board(projectId, boardId);
    const rows = this.#db.prepare<[string, number], ElementRow>('SELECT id, body, rev, deletedAt FROM workboard_elements WHERE boardId = ? AND rev > ?').all(boardId, rev);
    const live = rows.filter(({ deletedAt }) => deletedAt === null);
    return { board: this.#info(row), elements: live.map(({ body }) => parsed(body)), gone: rows.filter(({ deletedAt }) => deletedAt !== null).map(({ id }) => id) };
  }

  /** Makes the changes of a batch, all or none. */
  change(request: BatchRequest): ChangeAnswer {
    if (request.ops.length > LIMITS.ops) fail(`At most ${LIMITS.ops} changes at once.`);
    const answer = this.#db.transaction(() => this.#apply(request)).immediate();
    if (answer.ok && answer.changed.length > 0) this.#onChange({ projectId: request.projectId, boardId: request.boardId, rev: answer.rev });
    return answer;
  }

  /** What was taken away from a board and can still be had back, the last first. */
  deleted(projectId: string, boardId: string): DeletedElement[] {
    this.#board(projectId, boardId);
    const rows = this.#db.prepare<[string, number], ElementRow>('SELECT id, body, rev, deletedAt FROM workboard_elements WHERE boardId = ? AND deletedAt IS NOT NULL ORDER BY deletedAt DESC LIMIT ?').all(boardId, LIMITS.elements);
    return rows.flatMap(({ body, deletedAt }) => (deletedAt === null ? [] : [{ element: parsed(body), deletedAt }]));
  }

  /** What agents changed on a board, the last first. */
  agentChanges(projectId: string, boardId: string): AgentChange[] {
    this.#board(projectId, boardId);
    const rows = this.#db.prepare<[string, number], ChangeRow>('SELECT * FROM workboard_changes WHERE boardId = ? ORDER BY at DESC, rowid DESC LIMIT ?').all(boardId, SHOWN_CHANGES);
    return rows.map(({ id, sessionId, author, at, summary, changes, revertedAt }) => ({ id, by: { session: sessionId, name: author }, at, summary, ids: (JSON.parse(changes) as BoardChange[]).map((change) => change.id), isReverted: revertedAt !== null }));
  }

  /** Takes back what an agent changed, but for what was changed again after it. */
  revert(projectId: string, changeId: string): ChangeAnswer {
    const row = this.#db.prepare<[string, string], ChangeRow>('SELECT * FROM workboard_changes WHERE id = ? AND projectId = ?').get(changeId, projectId) ?? fail('This change is no longer kept.');
    if (row.revertedAt !== null) fail('This change was taken back already.');
    const answer = this.change({ projectId, boardId: row.boardId, ops: inverseOf(JSON.parse(row.changes) as BoardChange[]), by: USER, stale: 'skip' });
    if (answer.ok) this.#db.prepare<[string, string]>('UPDATE workboard_changes SET revertedAt = ? WHERE id = ?').run(this.#stamp(), changeId);
    return answer;
  }

  /** How many elements the agents of a session took away from a board since a time. */
  deletedBy(boardId: string, sessionId: string, since: Date): number {
    const rows = this.#db.prepare<[string, string, string], { changes: string }>('SELECT changes FROM workboard_changes WHERE boardId = ? AND sessionId = ? AND at >= ?').all(boardId, sessionId, since.toISOString());
    return rows.flatMap(({ changes }) => JSON.parse(changes) as BoardChange[]).filter(({ before, after }) => after.isDeleted && before?.isDeleted === false).length;
  }

  /** What was taken away too long ago goes for good. */
  sweep(): void {
    sweepWorkboards(this.#db, new Date(this.#now().getTime() - KEPT_DAYS * DAY_MS).toISOString());
  }

  #apply({ projectId, boardId, ops, by, stale, summary }: BatchRequest): ChangeAnswer {
    const row = this.#board(projectId, boardId);
    const find = this.#db.prepare<[string, string], ElementRow>('SELECT id, body, rev, deletedAt FROM workboard_elements WHERE boardId = ? AND id = ?');
    const read = (id: string): Kept | null => {
      const found = find.get(boardId, id);
      return found ? keptOf(found) : null;
    };
    const answer = applyBatch(read, { ops, by, stale });
    if (!answer.ok) return { ok: false, error: answer.error, ...(answer.stale && { stale: answer.stale }) };
    const { changes } = answer;
    if (changes.length === 0) return { ok: true, rev: row.rev, changed: [], gone: [], stale: answer.stale };
    const added = changes.filter(({ before, after }) => !after.isDeleted && (before === null || before.isDeleted)).length;
    if (added > 0 && this.#count(boardId) + added > LIMITS.elements) return { ok: false, error: `A board has at most ${LIMITS.elements} elements.` };
    const rev = row.rev + 1;
    this.#write(row, changes, rev);
    const changeId = by.session === null ? undefined : this.#note(row, by, summary ?? '', changes);
    const live = changes.filter(({ after }) => !after.isDeleted);
    return { ok: true, rev, changed: changes.map(({ id }) => id), elements: live.map(({ after }) => after.element), gone: changes.filter(({ after }) => after.isDeleted).map(({ id }) => id), stale: answer.stale, ...(changeId && { changeId }) };
  }

  #write({ id: boardId, projectId }: BoardRow, changes: readonly BoardChange[], rev: number): void {
    const at = this.#stamp();
    const save = this.#db.prepare<[string, string, string, string, number, string, string | null]>('INSERT OR REPLACE INTO workboard_elements (boardId, id, projectId, body, rev, updatedAt, deletedAt) VALUES (?, ?, ?, ?, ?, ?, ?)');
    for (const { id, after } of changes) save.run(boardId, id, projectId, JSON.stringify(after.element), rev, at, after.isDeleted ? at : null);
    this.#db.prepare<[number, string, string]>('UPDATE workboards SET rev = ?, updatedAt = ? WHERE id = ?').run(rev, at, boardId);
  }

  /** Keeps what an agent changed, to show it and to take it back. */
  #note({ id: boardId, projectId }: BoardRow, { session, name }: Author, summary: string, changes: readonly BoardChange[]): string {
    const id = this.#newId();
    this.#db.prepare<[string, string, string, string, string, string, string, string]>('INSERT INTO workboard_changes (id, boardId, projectId, sessionId, author, at, summary, changes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id, boardId, projectId, session ?? '', name, this.#stamp(), summary, JSON.stringify(changes));
    return id;
  }

  #insert(projectId: string, name: string, paper: Paper): BoardRow {
    const at = this.#stamp();
    const last = this.#rows(projectId).at(-1);
    const row: BoardRow = { id: this.#newId(), projectId, name, paper, position: (last?.position ?? -1) + 1, rev: 1, createdAt: at, updatedAt: at, deletedAt: null };
    this.#db.prepare<[string, string, string, string, number, number, string, string]>('INSERT INTO workboards (id, projectId, name, paper, position, rev, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(row.id, projectId, name, paper, row.position, row.rev, at, at);
    return row;
  }

  #rows(projectId: string): BoardRow[] {
    return this.#db.prepare<[string], BoardRow>('SELECT * FROM workboards WHERE projectId = ? AND deletedAt IS NULL ORDER BY position, createdAt').all(projectId);
  }

  #board(projectId: string, boardId: string): BoardRow {
    return this.#db.prepare<[string, string], BoardRow>('SELECT * FROM workboards WHERE id = ? AND projectId = ? AND deletedAt IS NULL').get(boardId, projectId) ?? fail('There is no such board in this project.');
  }

  #count(boardId: string): number {
    return this.#db.prepare<[string], { count: number }>('SELECT COUNT(*) AS count FROM workboard_elements WHERE boardId = ? AND deletedAt IS NULL').get(boardId)?.count ?? 0;
  }

  #info({ id, name, paper, rev }: BoardRow, count = this.#count(id)): BoardInfo {
    return { id, name, paper: isPaper(paper) ? paper : 'dots', rev, count };
  }

  #stamp(): string {
    return this.#now().toISOString();
  }

  /** The list of the boards changed, or a board itself: not what is on it. */
  #tell({ projectId, rev }: BoardRow): void {
    this.#onChange({ projectId, boardId: null, rev });
  }
}
