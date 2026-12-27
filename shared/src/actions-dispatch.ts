// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The fields of "Run workflow" and what is sent for them (part of actions-model.ts). No DOM, no Node.
import type { DispatchField } from './actions-types';
import { textOf } from './text-of';

const INPUT_TYPES: readonly DispatchField['type'][] = Object.freeze(['string', 'boolean', 'choice', 'number', 'environment']);
const MAX_INPUTS = 25;
const MAX_INPUTS_SIZE = 65535;

function plain(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'object') return '';
  return textOf(value);
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object';
const isList = (value: unknown): value is unknown[] => Array.isArray(value);

/** The value a field starts with. */
function fieldDefault(type: DispatchField['type'], declared: unknown, options: string[]): string {
  if (type === 'boolean') return String(declared) === 'true' ? 'true' : 'false';
  const fallback = plain(declared);
  return type === 'choice' && !fallback ? (options.at(0) ?? '') : fallback;
}

/** One field, from what the file says of the input. */
function dispatchField(name: string, given: unknown): DispatchField {
  const def = isRecord(given) ? given : {};
  const type: DispatchField['type'] = INPUT_TYPES.find((known) => known === def.type) ?? 'string';
  const options: string[] = type === 'choice' && isList(def.options) ? def.options.map(plain) : [];
  return {
    name,
    type,
    description: plain(def.description),
    required: def.required === true || def.required === 'true',
    default: fieldDefault(type, def.default, options),
    options,
  };
}

/**
 * The fields of the "Run workflow" form from a workflow's
 * `on.workflow_dispatch.inputs`: { name, type, description, required,
 * default, options }, in the file's order. An unknown type is a string.
 */
function dispatchFields(inputs: unknown): DispatchField[] {
  if (!isRecord(inputs) || isList(inputs)) return [];
  return Object.keys(inputs).map((name) => dispatchField(name, inputs[name]));
}

/** What is wrong with a value for its field's type, or null. */
function typeProblem(field: DispatchField, value: string): string | null {
  if (field.type === 'boolean' && value !== 'true' && value !== 'false') return 'Either true or false';
  if (field.type === 'choice' && value && !field.options.includes(value)) return 'Not one of the options';
  if (field.type === 'number' && value && !Number.isFinite(Number(value))) return 'Not a number';
  return null;
}

/** What is wrong with a field's value, or null. */
function fieldProblem(field: DispatchField, value: string): string | null {
  const wrong = typeProblem(field, value);
  if (wrong) return wrong;
  return field.required && !value.trim() ? 'Required' : null;
}

/** The value of each field as a string, and what is wrong with those that are not right. */
function readInputs(list: DispatchField[], given: Record<string, unknown>): { inputs: Record<string, string>; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  for (const key of Object.keys(given)) {
    if (!list.some((f) => f.name === key)) errors[key] = 'The workflow has no such input';
  }
  const inputs: Record<string, string> = {};
  for (const field of list) {
    const raw = Object.hasOwn(given, field.name) ? given[field.name] : field.default;
    const value = raw === undefined || raw === null ? '' : textOf(raw);
    const problem = fieldProblem(field, value);
    if (problem) errors[field.name] = problem;
    else inputs[field.name] = value;
  }
  return { inputs, errors };
}

/**
 * The inputs to send for the form's values, every value a string as GitHub
 * takes them: { inputs } or { errors: { name: words }, error }.
 */
function validateDispatch(fields: DispatchField[], values: Record<string, string | boolean | number>): { inputs: Record<string, string>; errors?: undefined; error?: undefined } | { errors: Record<string, string>; error: string; inputs?: undefined } {
  const list: DispatchField[] = Array.isArray(fields) ? fields : [];
  const given: unknown = values;
  const { inputs, errors } = readInputs(list, isRecord(given) ? given : {});
  if (list.length > MAX_INPUTS) return { errors, error: `GitHub takes at most ${MAX_INPUTS} inputs; this workflow declares ${list.length}.` };
  if (Object.keys(errors).length) return { errors, error: 'Some inputs need a look.' };
  if (JSON.stringify(inputs).length > MAX_INPUTS_SIZE) return { errors, error: 'The inputs are longer than GitHub takes (65,535 characters together).' };
  return { inputs };
}

export { INPUT_TYPES, MAX_INPUTS, dispatchFields, validateDispatch };
