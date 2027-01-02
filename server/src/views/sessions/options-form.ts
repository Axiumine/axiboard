// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The launch options of one CLI as fields of a form, from the list the desktop's form uses (session-config), with its
// rules: "Dangerous Skip" among the permission modes, the efforts Codex's model takes, "More options" for the optional
// fields without a value, and the same checks. Hidden fields never show, and on resume neither do the ones only a new
// session reads.
import { withAccounts } from '@axiboard/shared/session-accounts';
import { fieldsBehindMore, fieldsFor, normalizeOverrides, type Choice as OptionChoice, type Field as Option } from '@axiboard/shared/session-config';
import type { ClaudeAccount } from '@axiboard/shared/remote/dto';
import { useState } from 'react';
import { messageOf } from '../../ui/hooks';
import type { Field, FormValues } from '../../ui/kit';
import type { CodexModel } from './codex-models';

export interface OptionsShape {
  /** The session is resumed: what only a new one reads is left out. */
  readonly resume?: boolean;
  /** More fields to leave out, by key. */
  readonly without?: readonly string[];
  /** The computer's Claude accounts; with fewer than two the field is not offered. */
  readonly accounts?: readonly ClaudeAccount[];
  /** Codex's models: which efforts the chosen one takes. */
  readonly codex?: readonly CodexModel[];
}

type Values = Readonly<Record<string, unknown>>;

/** The permission choice that is no mode: every prompt is skipped. */
const SKIP = 'dangerous-skip';
const DANGEROUS: OptionChoice = { value: SKIP, label: 'Dangerous Skip', desc: 'Skip all permission prompts' };

function optionsShown(runtime: string, { resume = false, without = [], accounts = [] }: OptionsShape): Option[] {
  const listed = withAccounts(fieldsFor(runtime), accounts.length > 1 ? accounts : []);
  return listed.filter((field) => !field.hidden && !(resume && field.newOnly) && !without.includes(field.key));
}

/** A choice's id in a form: null, "no choice of its own", is the empty one. */
const idOf = (value: string | null): string => value ?? '';

/** A description has no full stop of its own: it gets one where suggestions follow it. */
const helpOf = (description: string | undefined, suggestions: readonly string[] = []): string => (suggestions.length ? [description && `${description}.`, `Such as ${suggestions.join(', ')}.`].filter(Boolean).join(' ') : (description ?? ''));

/** The effort levels the chosen model of Codex takes; null when the catalog does not say, and every level stays. */
function effortsOf({ modelField }: Option, values: Values, codex: readonly CodexModel[]): ReadonlySet<string> | null {
  if (!modelField) return null;
  const efforts = codex.find(({ slug }) => slug === values[modelField])?.efforts ?? [];
  return efforts.length ? new Set(efforts) : null;
}

const lacks = (supported: ReadonlySet<string> | null, value: unknown): boolean => !!supported && typeof value === 'string' && value !== '' && !supported.has(value);

interface Picked {
  readonly set: unknown;
  readonly supported: ReadonlySet<string> | null;
}

function choiceField(option: Option, listed: readonly OptionChoice[], { set, supported }: Picked): Field {
  const { key, label = key } = option;
  const current = typeof set === 'string' ? set : '';
  const dropped = lacks(supported, current);
  const value = dropped ? '' : current;
  const note = dropped ? `The model does not support ${current}, so this is back to Default.` : listed.find((choice) => idOf(choice.value) === value)?.desc;
  // A level picked before the model was changed stays in the form's own values: it reads as the Default that is sent.
  const titleOf = (choice: OptionChoice): string => (dropped && choice.value === current ? 'Default' : choice.label);
  const choices = listed.map((choice) => ({ id: idOf(choice.value), title: titleOf(choice), ...(lacks(supported, choice.value) ? { disabled: true } : {}) }));
  return { id: key, label, help: [option.description, note].filter(Boolean).join(' · '), kind: 'choice', value, choices };
}

function textField(option: Option, set: unknown, codex: readonly CodexModel[]): Field {
  const { key, label = key, description, placeholder } = option;
  const suggestions = option.catalog ? codex.filter(({ visible }) => visible).map(({ slug }) => slug) : option.suggestions;
  return { id: key, label, help: helpOf(description, suggestions), kind: 'text', value: typeof set === 'string' ? set : '', multiline: option.type === 'textarea', ...(placeholder ? { placeholder } : {}) };
}

function fieldOf(option: Option, values: Values, codex: readonly CodexModel[]): Field {
  const { key, label = key } = option;
  const set = values[key] === undefined ? option.default : values[key];
  if (option.type === 'boolean') return { id: key, label, help: helpOf(option.description), kind: 'switch', value: set === true };
  if (!option.choices) return textField(option, set, codex);
  if (option.type !== 'permission') return choiceField(option, option.choices, { set, supported: effortsOf(option, values, codex) });
  const picked = values['dangerouslySkipPermissions'] === true ? SKIP : set;
  return choiceField(option, [...option.choices, DANGEROUS], { set: picked, supported: null });
}

/** The fields of the CLI, showing `values` (the folder's defaults and what was changed). */
export function optionFields(runtime: string, values: Values, shape: OptionsShape = {}): Field[] {
  const { codex = [] } = shape;
  return optionsShown(runtime, shape).map((option) => fieldOf(option, values, codex));
}

/**
 * The optional fields without a value wait behind a "More options" switch, as on the desktop. `given` is what the form
 * opened with, so a field that is being written in is never put away.
 */
function foldMore(runtime: string, fields: readonly Field[], { given, open }: { given: Values; open: boolean }): Field[] {
  const behind = new Set(fieldsBehindMore(runtime, { ...given }));
  const tucked = fields.filter((field) => behind.has(field.id));
  if (!tucked.length) return [...fields];
  const more: Field = { kind: 'switch', id: 'more', label: 'More options', value: open, help: tucked.map((field) => field.label).join(', ') };
  return [...fields.filter((field) => !behind.has(field.id)), more, ...(open ? tucked : [])];
}

/** What a form shows: the fields of the CLI with what was changed, the optional ones behind "More options". */
export function formFields(runtime: string, { given, own, shape }: { given: Values; own: FormValues; shape: OptionsShape }): Field[] {
  return foldMore(runtime, optionFields(runtime, { ...given, ...own }, shape), { given, open: own['more'] === true });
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
  const clear = (): void => setValues({});
  return { values, keep, clear };
}

/** A permission picked is a mode and the skip flag, as the desktop's button sets both. */
function permissionPicked(mode: unknown): Values {
  if (mode === undefined) return {};
  return mode === SKIP ? { permissionMode: '', dangerouslySkipPermissions: true } : { dangerouslySkipPermissions: false };
}

/** An effort the model does not take goes back to Default: a scheduled run starts with nobody watching. */
function effortsDropped(runtime: string, values: Values, codex: readonly CodexModel[]): Record<string, string> {
  const dropped = fieldsFor(runtime).filter((field) => lacks(effortsOf(field, values, codex), values[field.key]));
  return Object.fromEntries(dropped.map((field) => [field.key, '']));
}

/** What counts as changed by the user for an agent: an effort that went back to Default too, else the agent's own is sent. */
export function editedOptions(runtime: string, { given, own, codex }: { given: Values; own: FormValues; codex: readonly CodexModel[] }): FormValues {
  return { ...effortsDropped(runtime, { ...given, ...own }, codex), ...own };
}

/**
 * The options to launch with: what the form holds for the fields it shows, and the defaults for the others. A field that
 * is not on screen never takes a value from the form, which may still hold one of another CLI.
 */
export function optionsOf(runtime: string, values: FormValues, defaults: Values, shape: OptionsShape = {}): Record<string, unknown> {
  const shown = new Map(optionsShown(runtime, shape).map((option) => [option.key, option]));
  const typed = Object.fromEntries(Object.entries(values).filter(([key]) => shown.has(key)));
  const chosen: Record<string, unknown> = { ...defaults, ...typed, ...permissionPicked(typed['permissionMode']) };
  const merged: Record<string, unknown> = { ...chosen, ...effortsDropped(runtime, chosen, shape.codex ?? []) };
  const kept = fieldsFor(runtime).filter((field) => merged[field.key] !== undefined && !(shape.resume && field.newOnly) && !shape.without?.includes(field.key));
  return Object.fromEntries(
    kept.map((field) => {
      const value = merged[field.key];
      if (value === '' && shown.get(field.key)?.choices?.some((choice) => choice.value === null)) return [field.key, null];
      return [field.key, field.type === 'text' && typeof value === 'string' ? value.trim() : value];
    }),
  );
}

/** Why the desktop's form would not take what is written; '' when it does. */
export function optionsProblem(runtime: string, options: Values): string {
  const written = new Set(fieldsFor(runtime).flatMap((field) => (field.type === 'text' || field.type === 'textarea' ? [field.key] : [])));
  try {
    normalizeOverrides(runtime, Object.fromEntries(Object.entries(options).filter(([key, value]) => written.has(key) && typeof value === 'string')));
    return '';
  } catch (error) {
    return messageOf(error);
  }
}
