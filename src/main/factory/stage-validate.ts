// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// stage-validate.ts: a light structural check of what a stage answered, against the JSON schema it was given (schemas.ts):
// the type of each value, the required keys and the enums. It says which field is wrong, in plain words.
import { isList } from '../../common/unknown-values';

type Json = Record<string, unknown>;
/** A schema of schemas.ts, with the type its answers have (common/factory/outputs.d.ts). */
type AnswerSchema<T> = Json & { readonly answersAs?: T };

const isRecord = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

const TYPES = new Map<string, (value: unknown) => boolean>([
  ['string', (value) => typeof value === 'string'],
  ['boolean', (value) => typeof value === 'boolean'],
  ['array', (value) => Array.isArray(value)],
  ['object', isRecord],
]);

const SHOWN_CHARS = 40;

const label = (path: string): string => (path === '' ? 'the answer' : path);
const child = (path: string, key: string): string => (path === '' ? key : `${path}.${key}`);

function shown(value: unknown): string {
  const text = JSON.stringify(value);
  return text.length > SHOWN_CHARS ? `${text.slice(0, SHOWN_CHARS)}...` : text;
}

/** The first problem with the items of an array, or null. */
function itemsProblem(value: unknown[], items: unknown, path: string): string | null {
  if (!isRecord(items)) return null;
  for (const [index, item] of value.entries()) {
    const found = problemOf(item, items, `${path}[${index}]`);
    if (found) return found;
  }
  return null;
}

/** The first problem with the keys of an object, or null: a required key that is missing, or a value that is wrong. */
function propertiesProblem(value: Json, schema: Json, path: string): string | null {
  const properties = isRecord(schema.properties) ? schema.properties : {};
  const required = isList(schema.required) ? schema.required : [];
  const missing = required.find((key) => typeof key === 'string' && !(key in value));
  if (typeof missing === 'string') return `${child(path, missing)} is missing`;
  for (const [key, sub] of Object.entries(properties)) {
    const found = key in value && isRecord(sub) ? problemOf(value[key], sub, child(path, key)) : null;
    if (found) return found;
  }
  return null;
}

/** The first problem with a value against a schema of the kind schemas.ts builds, or null. */
function problemOf(value: unknown, schema: Json, path: string): string | null {
  const type = String(schema.type);
  if (TYPES.get(type)?.(value) !== true) return `${label(path)} must be of type ${type} (got ${shown(value)})`;
  const allowed = isList(schema.enum) ? schema.enum : [];
  if (allowed.length > 0 && !allowed.includes(value)) {
    return `${label(path)} must be one of ${allowed.join(', ')} (got ${shown(value)})`;
  }
  if (Array.isArray(value)) return itemsProblem(value, schema.items, path);
  return isRecord(value) ? propertiesProblem(value, schema, path) : null;
}

/** What is wrong with an answer, in words naming the field, or null when it has the shape the schema asks for. */
function schemaProblem(value: unknown, schema: Json): string | null {
  return problemOf(value, schema, '');
}

/** Whether an answer is one its schema accepts. */
function fits<T>(value: unknown, schema: AnswerSchema<T>): value is T {
  return schemaProblem(value, schema) === null;
}

export { fits, schemaProblem };
export type { AnswerSchema };
