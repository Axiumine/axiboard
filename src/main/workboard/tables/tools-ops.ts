// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// update_tables' ops as the changes of a table (shared/src/workboard/data/ops.ts), by names.
import type { Property, PropertyType, TableDef, View } from '../../../../shared/src/workboard/data/model';
import { PROPERTY_TYPES, VIEW_TYPES } from '../../../../shared/src/workboard/data/model';
import type { TableOp } from '../../../../shared/src/workboard/data/ops';
import { newViews } from '../../../../shared/src/workboard/data/new-table';
import { operatorsOf } from '../../../../shared/src/workboard/data/filters';
import { fail, idList, oneOf, only, record, word, type Args } from '../tools-args';
import { optionsNamed, propertyNamed, valuesOf } from './tools-values';

export interface Translating {
  def: TableDef;
  newId: () => string;
  /** Read again after each op that changes it. */
  ops: TableOp[];
  added: string[];
}

const CHOICES = new Set(['select', 'multi_select', 'status']);
const TYPES: readonly PropertyType[] = PROPERTY_TYPES.filter((type) => type !== 'title');

function newProperty(given: unknown, newId: () => string): Property {
  const fields = record(given, 'A property');
  only(fields, ['name', 'type', 'options'], 'A property');
  const type = oneOf(fields['type'] ?? 'text', TYPES, '"type"');
  const options = CHOICES.has(type) ? { options: optionsNamed(type, fields['options'] ?? [], [], newId) } : {};
  return { id: newId(), name: word(fields['name'], '"name"'), type, ...options };
}

const withProperty = (def: TableDef, property: Property): TableDef => ({ ...def, properties: [...def.properties.filter((one) => one.id !== property.id), property] });

/** The table a "create" makes: "Name" and what is asked. */
export function createdDef(op: Args, newId: () => string): TableDef {
  only(op, ['create', 'properties'], 'create');
  const given = op['properties'] ?? [];
  const title: Property = { id: 'title', name: 'Name', type: 'title' };
  const others = (Array.isArray(given) ? (given as unknown[]) : fail('"properties" must be a list.')).filter((one) => String(record(one, 'A property')['name']).toLowerCase() !== 'name');
  const properties = [title, ...others.map((one) => newProperty(one, newId))];
  const group = properties.find((property) => property.type === 'status' || property.type === 'select')?.id;
  return { name: word(op['create'], '"create"'), properties, views: newViews(group) };
}

function setProperty(run: Translating, op: Args): void {
  only(op, ['set_property', 'name', 'type', 'options'], 'set_property');
  const had = propertyNamed(run.def.properties, op['set_property']);
  const allowed: readonly string[] = had.type === 'title' ? ['title'] : TYPES;
  const type = op['type'] === undefined ? had.type : oneOf(op['type'], allowed, '"type"');
  const names = op['options'] ?? had.options?.map((option) => option.name) ?? [];
  const options = CHOICES.has(type) ? { options: optionsNamed(type, names, had.options ?? [], run.newId) } : {};
  const property: Property = { id: had.id, name: op['name'] === undefined ? had.name : word(op['name'], '"name"'), type, ...(had.format && { format: had.format }), ...options };
  run.def = withProperty(run.def, property);
  run.ops.push({ op: 'put_property', property });
}

function viewRules(def: TableDef, given: unknown): NonNullable<View['filter']> {
  const list = Array.isArray(given) ? (given as unknown[]) : fail('"filter" must be a list of {property, op, value}.');
  const rules = list.map((one) => {
    const { property, op, value } = record(one, 'A filter');
    const found = propertyNamed(def.properties, property);
    const name = oneOf(op, operatorsOf(found.type), `The "op" of ${found.name}`);
    const choice = CHOICES.has(found.type) && typeof value === 'string';
    const id = choice ? found.options?.find((option) => option.name.toLowerCase() === value.toLowerCase())?.id : undefined;
    return { property: found.id, op: name, ...(value !== undefined && { value: id ?? value }) };
  });
  return { match: 'all', rules };
}

export function sortOf(def: TableDef, given: unknown): NonNullable<View['sorts']> {
  const text = word(given, '"sort"');
  const isDown = text.startsWith('-');
  return [{ property: propertyNamed(def.properties, isDown ? text.slice(1) : text).id, dir: isDown ? 'desc' : 'asc' }];
}

function putView(run: Translating, op: Args): void {
  only(op, ['put_view'], 'put_view');
  const given = record(op['put_view'], '"put_view"');
  only(given, ['name', 'type', 'group', 'sort', 'filter'], 'A view');
  const name = word(given['name'], '"name"');
  const had = run.def.views.find((view) => view.name.toLowerCase() === name.toLowerCase());
  const view: View = {
    ...(had ?? { id: run.newId(), name, type: 'table' }),
    ...(given['type'] !== undefined && { type: oneOf(given['type'], VIEW_TYPES, '"type"') }),
    ...(given['group'] !== undefined && { group: propertyNamed(run.def.properties, given['group']).id }),
    ...(given['sort'] !== undefined && { sorts: sortOf(run.def, given['sort']) }),
    ...(given['filter'] !== undefined && { filter: viewRules(run.def, given['filter']) }),
  };
  run.def = { ...run.def, views: [...run.def.views.filter((one) => one.id !== view.id), view] };
  run.ops.push({ op: 'put_view', view });
}

type Reader = (run: Translating, op: Args) => void;

const READERS: Readonly<Record<string, Reader>> = {
  add: (run, op) => {
    only(op, ['add'], 'add');
    const id = `r${run.newId()}`;
    run.added.push(id);
    run.ops.push({ op: 'add', id, values: valuesOf(run.def.properties, op['add']) });
  },
  set: (run, op) => {
    only(op, ['set', 'values'], 'set');
    run.ops.push({ op: 'set', id: word(op['set'], '"set"'), values: valuesOf(run.def.properties, op['values']) });
  },
  delete: (run, op) => {
    run.ops.push(...idList(op['delete'], '"delete"').map((id): TableOp => ({ op: 'delete', id })));
  },
  restore: (run, op) => {
    run.ops.push(...idList(op['restore'], '"restore"').map((id): TableOp => ({ op: 'restore', id })));
  },
  add_property: (run, op) => {
    const property = newProperty(op['add_property'], run.newId);
    run.def = withProperty(run.def, property);
    run.ops.push({ op: 'put_property', property });
  },
  set_property: setProperty,
  delete_property: (run, op) => {
    const { id } = propertyNamed(run.def.properties, op['delete_property']);
    run.ops.push({ op: 'delete_property', id });
  },
  put_view: putView,
  delete_view: (run, op) => {
    const name = word(op['delete_view'], '"delete_view"').toLowerCase();
    const view = run.def.views.find((one) => one.name.toLowerCase() === name) ?? fail(`There is no view "${name}".`);
    run.ops.push({ op: 'delete_view', id: view.id });
  },
  rename: (run, op) => {
    run.ops.push({ op: 'rename', name: word(op['rename'], '"rename"') });
  },
};

export function translate(run: Translating, given: readonly unknown[]): void {
  for (const [at, value] of given.entries()) {
    const op = record(value, `ops[${at}]`);
    const kind = Object.keys(READERS).find((name) => op[name] !== undefined);
    const read = kind === undefined ? undefined : READERS[kind];
    if (!read) fail(`ops[${at}] is none of: ${Object.keys(READERS).join(', ')}.`);
    else read(run, op);
  }
}
