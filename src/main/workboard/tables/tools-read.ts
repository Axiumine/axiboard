// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// read_tables: the tables of a project, or one of them with its records, as a view shows them or as asked.
import { KEPT_DAYS } from '../../../../shared/src/workboard/limits';
import type { TablePage } from '../../../../shared/src/workboard/data/answers';
import type { Property, TableDef, TableRecord, View } from '../../../../shared/src/workboard/data/model';
import { queryRecords } from '../../../../shared/src/workboard/data/query';
import { columnsOf } from '../../../../shared/src/workboard/data/schema';
import { fail, only, word, type Args } from '../tools-args';
import type { TableService } from './service';
import { sortOf } from './tools-ops';
import { namedValues, propertyNamed } from './tools-values';

const KEYS = ['project', 'table', 'view', 'search', 'filter', 'sort', 'ids', 'limit', 'offset', 'deleted'];
/** The characters of the records of one answer. */
const MOST = 60_000;

const viewNamed = (def: TableDef, name: unknown): View | undefined => {
  if (name === undefined) return undefined;
  const wanted = word(name, '"view"');
  const found = def.views.find((view) => view.name.toLowerCase() === wanted.toLowerCase() || view.id === wanted);
  return found ?? fail(`There is no view "${wanted}". Views: ${def.views.map((view) => view.name).join(', ')}.`);
};

function rulesOf(def: TableDef, filter: unknown) {
  if (filter === undefined) return undefined;
  const list = Array.isArray(filter) ? (filter as Record<string, unknown>[]) : fail('"filter" must be a list of {property, op, value}.');
  return { match: 'all' as const, rules: list.map(({ property, op, value }) => ({ property: propertyNamed(def.properties, property).id, op: String(op), value })) };
}

function shownBy(page: TablePage, args: Args): TableRecord[] {
  const { def } = page;
  const view = viewNamed(def, args['view']);
  const filter = rulesOf(def, args['filter']) ?? view?.filter;
  const sorts = args['sort'] === undefined ? view?.sorts : sortOf(def, args['sort']);
  const search = typeof args['search'] === 'string' ? args['search'] : '';
  const found = queryRecords(def.properties, page.records, { filter, sorts, search });
  const ids = args['ids'];
  return Array.isArray(ids) ? found.filter((record) => ids.includes(record.id)) : found;
}

/** As many as fit in one answer. */
function fitting(properties: readonly Property[], records: readonly TableRecord[]): Record<string, unknown>[] {
  const shown: Record<string, unknown>[] = [];
  let room = MOST;
  for (const record of records) {
    const named = namedValues(properties, record);
    room -= JSON.stringify(named).length;
    if (room < 0 && shown.length > 0) break;
    shown.push(named);
  }
  return shown;
}

const aboutProperty = ({ name, type, options }: Property) => ({ name, type, ...(options && { options: options.map((option) => option.name) }) });

const count = (value: unknown, or: number): number => (typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : or);

export async function readTable(service: TableService, projectId: string, args: Args): Promise<Record<string, unknown>> {
  only(args, KEYS, 'read_tables');
  if (args['table'] === undefined) {
    const { tables, sources, removed } = service.list(projectId);
    return { tables, fromAxiboard: sources.map(({ id, name, readOnly }) => ({ id, name, readOnly })), ...(args['deleted'] === true && { deleted: removed }) };
  }
  const id = service.named(projectId, word(args['table'], '"table"'));
  if (args['deleted'] === true) {
    const def = service.store.def(projectId, id);
    return { deleted: service.history(projectId, id).deleted.map(({ record, deletedAt }) => ({ ...namedValues(def.properties, record), deletedAt })), note: `What was deleted is kept for ${KEPT_DAYS} days.` };
  }
  const page = await service.read(projectId, id);
  const found = shownBy(page, args);
  const offset = count(args['offset'], 0);
  const columns = columnsOf(page.def.properties, viewNamed(page.def, args['view']));
  const records = fitting(columns, found.slice(offset, offset + Math.min(count(args['limit'], 50) || 50, 500)));
  const next = offset + records.length;
  return {
    table: page.def.name,
    id,
    ...(page.readOnly && { readOnly: true }),
    properties: page.def.properties.map(aboutProperty),
    views: page.def.views.map(({ name, type }) => ({ name, type })),
    total: found.length,
    records,
    ...(next < found.length && { nextOffset: next }),
    ...(page.notice && { notice: page.notice }),
  };
}
