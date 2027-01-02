// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What can be asked of the tables of a project, the same for its tab, a paired device and an agent: its own tables
// (store.ts) and what of Axiboard is shown as one (sources/).
import type { ManageTablesAnswer, ManageTablesRequest } from '../../../common/ipc/workboard-tables-api';
import type { PageRequest, TableChangeAnswer, TableHistory, TableList, TablePage, TableSummary } from '../../../../shared/src/workboard/data/answers';
import type { TableDef } from '../../../../shared/src/workboard/data/model';
import { newTable } from '../../../../shared/src/workboard/data/new-table';
import type { TableOp } from '../../../../shared/src/workboard/data/ops';
import { isSourceId, isWritableSource, SOURCE_NAMES } from '../../../../shared/src/workboard/data/sources';
import { readTableFile, tableToCsv, writeTableFile } from '../../../../shared/src/workboard/data/transfer';
import type { Author } from '../../../../shared/src/workboard/types';
import { workboard } from '../current';
import { WorkboardError } from '../error';
import { USER } from '../store';
import type { Source } from './sources/source';
import type { TableStore } from './store';

export interface TableServiceDeps {
  store: TableStore;
  sources: readonly Source[];
  /** Whether there is such a project. */
  hasProject: (projectId: string) => boolean;
}

const fail = (message: string): never => {
  throw new WorkboardError(message);
};

export class TableService {
  readonly store: TableStore;
  readonly #deps: TableServiceDeps;

  constructor(deps: TableServiceDeps) {
    this.store = deps.store;
    this.#deps = deps;
  }

  list(projectId: string): TableList {
    this.#project(projectId);
    const tables = this.store.list(projectId).map((table): TableSummary => ({ ...table, readOnly: false }));
    const sources = this.#deps.sources.map((source): TableSummary => ({ id: source.id, name: SOURCE_NAMES[source.id], count: source.count?.(projectId) ?? null, readOnly: !isWritableSource(source.id) }));
    return { tables, sources, removed: this.store.removed(projectId) };
  }

  /** The id of the table or source named by an id or a name. */
  named(projectId: string, given: string): string {
    const { tables, sources } = this.list(projectId);
    const all = [...tables, ...sources];
    const found = all.find(({ id }) => id === given) ?? all.find(({ name }) => name.toLowerCase() === given.toLowerCase());
    if (found) return found.id;
    const has = all.map(({ id, name }) => [name, ' (', id, ')'].join('')).join(', ');
    return fail(`There is no table "${given}" in this project. It has: ${has}.`);
  }

  /** A page of a table; a source is read whole. */
  async read(projectId: string, tableId: string, page: PageRequest = {}): Promise<TablePage> {
    this.#project(projectId);
    if (!isSourceId(tableId)) return this.store.read(projectId, tableId, page);
    const { def, records, notice } = await this.#source(tableId).read(projectId);
    const { offset = 0, limit = records.length } = page;
    return { id: tableId, def, rev: 0, records: records.slice(offset, offset + limit), total: records.length, gone: [], readOnly: !isWritableSource(tableId), ...(notice && { notice }) };
  }

  /** What the user changed. What others touched meanwhile is left as it is, and named. */
  change(projectId: string, tableId: string, ops: readonly TableOp[], by: Author = USER): TableChangeAnswer {
    this.#project(projectId);
    if (!isSourceId(tableId)) return this.store.change({ projectId, tableId, ops, by, stale: 'skip' });
    const source = this.#source(tableId);
    return source.change ? source.change(projectId, ops) : { ok: false, error: `${SOURCE_NAMES[source.id]} is only read here.` };
  }

  manage(projectId: string, request: ManageTablesRequest): ManageTablesAnswer {
    this.#project(projectId);
    switch (request.do) {
      case 'create':
        return { id: this.store.create(projectId, request.def ?? newTable(request.name ?? 'Table'), request.records ?? []) };
      case 'import':
        return { id: this.#import(projectId, request.text) };
      case 'duplicate':
        return { id: this.#duplicate(projectId, request.tableId) };
      case 'remove':
        this.store.remove(projectId, request.tableId);
        return { id: request.tableId };
      case 'restore':
        this.store.restore(projectId, request.tableId);
        return { id: request.tableId };
      case 'export':
        return { id: request.tableId, file: this.file(projectId, request.tableId, request.format) };
    }
  }

  /** A table as a file, as CSV or as one that can be brought in again. */
  file(projectId: string, tableId: string, format: 'csv' | 'json'): { name: string; text: string } {
    const def: TableDef = this.store.def(projectId, tableId);
    const write = format === 'csv' ? tableToCsv : writeTableFile;
    return { name: `${def.name}.${format === 'csv' ? 'csv' : 'table.json'}`, text: write(def, this.store.records(tableId)) };
  }

  history(projectId: string, tableId: string): TableHistory {
    if (isSourceId(tableId)) return { deleted: [], changes: [] };
    return { deleted: this.store.deleted(projectId, tableId), changes: this.store.agentChanges(projectId, tableId) };
  }

  /** Takes back what an agent changed, but for what was changed again since. */
  revert(projectId: string, changeId: string, options?: { asAuthor?: boolean }): TableChangeAnswer {
    const answer = this.store.revert(projectId, changeId, options);
    if (answer.ok) workboard.log?.reverted(changeId);
    return answer;
  }

  #import(projectId: string, text: string): string {
    const read = readTableFile(text);
    if ('error' in read) return fail(read.error);
    return this.store.create(projectId, read.def, read.records);
  }

  #duplicate(projectId: string, tableId: string): string {
    const def = this.store.def(projectId, tableId);
    const records = this.store.records(tableId).map(({ id, order, values }) => ({ id, order, values }));
    return this.store.create(projectId, { ...def, name: `${def.name} copy`.slice(0, 120) }, records);
  }

  #source(id: string): Source {
    return this.#deps.sources.find((source) => source.id === id) ?? fail('Axiboard cannot show this here.');
  }

  #project(projectId: string): void {
    if (!this.#deps.hasProject(projectId)) fail('There is no such project.');
  }
}
