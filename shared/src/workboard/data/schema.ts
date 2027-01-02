// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// schema.ts — whether a property or a view is one a table can have. What a newer version added is let through: an unknown
// type or kind of view is kept as it is.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { COLORS } from '../colors';
import { listOf, number, oneOf, record, string } from '../fields';
import type { Check } from '../fields';
import { DATA_LIMITS, NUMBER_FORMATS, STATUS_GROUPS } from './model';
import type { Property, TableDef, View } from './model';

const ID = /^[0-9A-Za-z_-]{1,64}$/;
const id: Check = (value, at) => (typeof value === 'string' && ID.test(value) ? null : `${at} must be an id`);
const name = string(DATA_LIMITS.name, 1);

const option = record({ id, name, color: oneOf(...COLORS) }, { group: oneOf(...STATUS_GROUPS) });
const propertyShape = record({ id, name, type: string(40, 1) }, { options: listOf(option, DATA_LIMITS.options), format: oneOf(...NUMBER_FORMATS) });

const rule = record({ property: id, op: string(40, 1) });
const sort = record({ property: id, dir: oneOf('asc', 'desc') });
const widths: Check = (value, at) => (typeof value === 'object' && value !== null && Object.values(value).every((width) => number(40, 2000)(width, at) === null) ? null : `${at} must give widths from 40 to 2000`);
const viewShape = record({ id, name, type: string(40, 1) }, { filter: record({ match: oneOf('all', 'any'), rules: listOf(rule, DATA_LIMITS.rules) }), sorts: listOf(sort, DATA_LIMITS.sorts), group: id, hidden: listOf(id, DATA_LIMITS.properties), columns: listOf(id, DATA_LIMITS.properties), widths });

const twice = (items: readonly string[]): string | undefined => items.find((item, index) => items.indexOf(item) !== index);

const checkView = (view: unknown): string | null => viewShape(view, 'view');

function checkProperty(property: unknown): string | null {
  const wrong = propertyShape(property, 'property');
  if (wrong) return wrong;
  const { options = [], name: called } = property as Property;
  const again = twice(options.map((one) => one.name.toLowerCase())) ?? twice(options.map((one) => one.id));
  return again === undefined ? null : `"${called}" has the option ${again} twice`;
}

function checkList(items: readonly unknown[], most: number, check: (item: unknown) => string | null, what: string): string | null {
  if (items.length > most) return `A table has at most ${most} ${what}`;
  for (const item of items) {
    const wrong = check(item);
    if (wrong) return wrong;
  }
  return null;
}

/** What is wrong with a table's name, properties and views; null when nothing is. */
function checkDef({ name: called, properties, views }: TableDef): string | null {
  const wrong = name(called, 'name') ?? checkList(properties, DATA_LIMITS.properties, checkProperty, 'properties') ?? checkList(views, DATA_LIMITS.views, checkView, 'views');
  if (wrong) return wrong;
  if (properties.filter((property) => property.type === 'title').length !== 1) return 'A table has one title property, no more and no less';
  const same = twice(properties.map((property) => property.name.trim().toLowerCase()));
  if (same !== undefined) return `There is a property called "${same}" already`;
  return twice([...properties, ...views].map((one) => one.id)) === undefined ? null : 'Two properties or views have the same id';
}

const titleOf = (properties: readonly Property[]): Property | undefined => properties.find((property) => property.type === 'title');

/** The properties a view shows, from the left: the title first of all. */
function columnsOf(properties: readonly Property[], view: Pick<View, 'columns' | 'hidden'> | undefined): Property[] {
  const order = view?.columns ?? [];
  const hidden = new Set(view?.hidden ?? []);
  const place = (property: Property): number => {
    if (property.type === 'title') return -1;
    const at = order.indexOf(property.id);
    return at < 0 ? order.length : at;
  };
  return properties.filter((property) => property.type === 'title' || !hidden.has(property.id)).sort((a, b) => place(a) - place(b));
}

export { checkDef, checkProperty, checkView, columnsOf, titleOf };
