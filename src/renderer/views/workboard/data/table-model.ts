// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One table as a view holds it: read in pages, changed at once on what is shown and then by the computer, and read again
// when somebody else changes it. What was done here can be undone and done again.
import type { TableChangeAnswer, TablePage } from '../../../../../shared/src/workboard/data/answers';
import { applyTable, type TableSource } from '../../../../../shared/src/workboard/data/apply';
import type { TableDef, TableRecord } from '../../../../../shared/src/workboard/data/model';
import type { TableOp } from '../../../../../shared/src/workboard/data/ops';
import { isSourceId } from '../../../../../shared/src/workboard/data/sources';
import { messageOf } from '../../../../common/unknown-values';
import type { TablesHost } from './host';

export interface TableState {
  def: TableDef;
  records: ReadonlyMap<string, TableRecord>;
  rev: number;
  readOnly: boolean;
  notice: string | null;
  /** What the last change of records did, with an Undo beside it. */
  said: string | null;
  canUndo: boolean;
  canRedo: boolean;
}

const PAGE = 5000;
/** The steps of undo that are kept. */
const STEPS = 100;

type Listener = () => void;

function sourceOf({ def, records }: TableState): TableSource {
  let last = '';
  for (const { order } of records.values()) if (order > last) last = order;
  return {
    def,
    read: (id) => {
      const record = records.get(id);
      return record ? { record, isDeleted: false } : null;
    },
    all: () => [...records.values()],
    last: () => last,
    count: () => records.size,
  };
}

/** What is shown once these changes are made; what cannot be read here is left to the computer's answer. */
function optimistic(state: TableState, ops: readonly TableOp[]): TableState {
  const result = applyTable(sourceOf(state), { ops, stale: 'skip' });
  if (!result.ok) return state;
  const records = new Map(state.records);
  for (const { id, after } of result.changes.records) {
    if (after.isDeleted) records.delete(id);
    else records.set(id, after.record);
  }
  return { ...state, def: result.changes.def?.after ?? state.def, records };
}

export class TableModel {
  readonly #host: TablesHost;
  readonly #projectId: string;
  readonly id: string;
  #state: TableState | null = null;
  #error: string | null = null;
  #listeners = new Set<Listener>();
  #queue: Promise<unknown> = Promise.resolve();
  #undo: TableOp[][] = [];
  #redo: TableOp[][] = [];

  constructor(host: TablesHost, projectId: string, id: string) {
    this.#host = host;
    this.#projectId = projectId;
    this.id = id;
  }

  readonly subscribe = (listener: Listener): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };
  readonly state = (): TableState | null => this.#state;
  readonly error = (): string | null => this.#error;

  load(): Promise<void> {
    return this.#next(() => this.#load());
  }

  /** What changed since it was read; a source is read again whole. */
  refresh(): Promise<void> {
    return this.#next(async () => {
      const state = this.#state;
      if (!state || isSourceId(this.id)) return this.#load();
      const page = await this.#read({ since: state.rev });
      if (!page) return;
      const records = new Map(state.records);
      for (const record of page.records) records.set(record.id, record);
      for (const id of page.gone) records.delete(id);
      this.#set({ ...state, def: page.def, rev: page.rev, records });
    });
  }

  change(ops: TableOp[], said: string | null = null): Promise<string | null> {
    return this.#make(ops, said, (undo) => {
      if (undo.length > 0) this.#undo = [...this.#undo.slice(1 - STEPS), undo];
      this.#redo = [];
    });
  }

  undo(): Promise<string | null> {
    const ops = this.#undo.pop();
    return ops ? this.#make(ops, 'Undone.', (back) => this.#redo.push(back)) : Promise.resolve(null);
  }

  redo(): Promise<string | null> {
    const ops = this.#redo.pop();
    return ops ? this.#make(ops, 'Done again.', (back) => this.#undo.push(back)) : Promise.resolve(null);
  }

  /** Why the change was not made, or null. */
  #make(ops: TableOp[], said: string | null, keep: (undo: TableOp[]) => void): Promise<string | null> {
    const state = this.#state;
    if (!state || ops.length === 0) return Promise.resolve(null);
    this.#set({ ...optimistic(state, ops), said });
    return this.#next(async () => {
      const answer = await this.#host.change(this.#projectId, this.id, ops).catch((cause: unknown): TableChangeAnswer => ({ ok: false, error: messageOf(cause) }));
      if (answer.ok) keep(answer.undo);
      // The computer has the last word: its ids, its versions and what it left alone.
      await this.#load(answer.ok ? said : null);
      if (!answer.ok) return answer.error;
      return answer.stale.length > 0 ? 'Some of it had changed meanwhile and was left as it is.' : null;
    });
  }

  async #load(said: string | null = this.#state?.said ?? null): Promise<void> {
    const first = await this.#read({ offset: 0, limit: PAGE });
    if (!first) return;
    const all = [...first.records];
    while (all.length < first.total) {
      const page = await this.#read({ offset: all.length, limit: PAGE });
      if (!page || page.records.length === 0) break;
      all.push(...page.records);
    }
    const { def, rev, readOnly, notice = null } = first;
    this.#set({ def, rev, readOnly, notice, said, records: new Map(all.map((record) => [record.id, record])), canUndo: false, canRedo: false });
  }

  async #read(request: { offset?: number; limit?: number; since?: number }): Promise<TablePage | null> {
    const page = await this.#host.read(this.#projectId, this.id, request).catch((cause: unknown) => ({ error: messageOf(cause) }));
    if (!('error' in page)) {
      this.#error = null;
      return page;
    }
    this.#error = page.error;
    this.#tell();
    return null;
  }

  /** One thing at a time, in the order asked. */
  #next<T>(work: () => Promise<T>): Promise<T> {
    const done = this.#queue.then(work);
    this.#queue = done.catch(() => null);
    return done;
  }

  #set(state: TableState): void {
    this.#state = { ...state, canUndo: this.#undo.length > 0, canRedo: this.#redo.length > 0 };
    this.#tell();
  }

  #tell(): void {
    for (const listener of this.#listeners) listener();
  }
}
