// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The launch options of one CLI as fields of a form, from the list the desktop's form uses (session-config). Hidden
// fields never show, and on resume neither do the ones only a new session reads.
import { withAccounts } from '@axiboard/shared/session-accounts';
import { fieldsFor, type Field as Option } from '@axiboard/shared/session-config';
import type { ClaudeAccount } from '@axiboard/shared/remote/dto';
import { useState } from 'react';
import type { Field, FormValues } from '../../ui/kit';

export interface OptionsShape {
  /** The session is resumed: what only a new one reads is left out. */
  readonly resume?: boolean;
  /** More fields to leave out, by key. */
  readonly without?: readonly string[];
  /** The computer's Claude accounts; with fewer than two the field is not offered. */
  readonly accounts?: readonly ClaudeAccount[];
}

function optionsShown(runtime: string, { resume = false, without = [], accounts = [] }: OptionsShape): Option[] {
  const listed = withAccounts(fieldsFor(runtime), accounts.length > 1 ? accounts : []);
  return listed.filter((field) => !field.hidden && !(resume && field.newOnly) && !without.includes(field.key));
}

/** A choice's id in a form: null, "no choice of its own", is the empty one. */
const idOf = (value: string | null): string => value ?? '';

const helpOf = ({ description, suggestions }: Option): string => [description ?? '', suggestions?.length ? `Such as ${suggestions.join(', ')}.` : ''].filter(Boolean).join(' ');

function fieldOf(option: Option, value: unknown): Field {
  const { label = option.key } = option;
  const named = { id: option.key, label, help: helpOf(option) };
  const set = value === undefined ? option.default : value;
  if (option.type === 'boolean') return { ...named, kind: 'switch', value: set === true };
  if (option.choices) return { ...named, kind: 'choice', value: typeof set === 'string' ? set : '', choices: option.choices.map((choice) => ({ id: idOf(choice.value), title: choice.label })) };
  return { ...named, kind: 'text', value: typeof set === 'string' ? set : '', multiline: option.type === 'textarea', ...(option.placeholder ? { placeholder: option.placeholder } : {}) };
}

/** The fields of the CLI, showing `values` (the folder's defaults and what was changed). */
export function optionFields(runtime: string, values: Readonly<Record<string, unknown>>, shape: OptionsShape = {}): Field[] {
  return optionsShown(runtime, shape).map((option) => fieldOf(option, values[option.key]));
}

/** The ids of the options under a scope (the CLI, the folder): what was set under another is neither shown nor sent. */
export const scoped = (scope: string, fields: readonly Field[]): Field[] => fields.map((field) => ({ ...field, id: `${scope}:${field.id}` }));

/** What the form holds under the scope, by the keys of the options. */
export function unscoped(scope: string, values: FormValues): FormValues {
  const own = Object.entries(values).filter(([id]) => id.startsWith(`${scope}:`));
  return Object.fromEntries(own.map(([id, value]) => [id.slice(scope.length + 1), value] as const));
}

/** What the user changed. Only that is kept, so the defaults that arrive later, or are another folder's, still show. */
export function useEdits(first: FormValues = {}) {
  const [values, setValues] = useState<FormValues>(first);
  const keep = (all: FormValues, changed: string): void => setValues((was) => ({ ...was, ...Object.fromEntries(Object.entries(all).filter(([id]) => id === changed)) }));
  return { values, keep };
}

/**
 * The options to launch with: what the form holds for the fields it shows, and the defaults for the others. A field that
 * is not on screen never takes a value from the form, which may still hold one of another CLI.
 */
export function optionsOf(runtime: string, values: FormValues, defaults: Readonly<Record<string, unknown>>, shape: OptionsShape = {}): Record<string, unknown> {
  const shown = new Map(optionsShown(runtime, shape).map((option) => [option.key, option]));
  const merged: Record<string, unknown> = { ...defaults, ...Object.fromEntries(Object.entries(values).filter(([key]) => shown.has(key))) };
  const kept = fieldsFor(runtime).filter((field) => merged[field.key] !== undefined && !(shape.resume && field.newOnly) && !shape.without?.includes(field.key));
  return Object.fromEntries(
    kept.map((field) => {
      const value = merged[field.key];
      const noChoice = shown.get(field.key)?.choices?.some((choice) => choice.value === null) && value === '';
      return [field.key, noChoice ? null : value];
    }),
  );
}
