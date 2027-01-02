// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An action dialog of the History, as the desktop's: its title, its fields with their defaults from the settings, and
// what its button does. action-panel.tsx draws it; the dialogs are in branch-dialogs.ts, commit-dialogs.ts,
// tag-dialogs.ts and tree-dialogs.ts.
import { FORM_DEFAULTS } from '@axiboard/shared/git-graph-form';
import { refNameError, substituteSpaces } from '@axiboard/shared/git-ref-name';
import { isRecord } from '@axiboard/shared/is-record';
import type { Field, FormValues } from '../../ui/form-model';

/** What a dialog does with the repository it was opened on. */
export interface Acts {
  /** One action: '' when it went through, else git's words. */
  readonly run: (actionId: string, params: Readonly<Record<string, unknown>>) => Promise<string>;
  /** Asks before what cannot be undone, with the focus on No. */
  readonly confirm: (title: string, text: string, yes: string) => Promise<boolean>;
  /**
   * '' while what was checked out when the dialog opened still is, else what to say. With `commit`, the branch must
   * also have no commit more: a reset would lose it.
   */
  readonly moved: (commit?: boolean) => Promise<string>;
  readonly copy: (text: string) => void;
}

export interface ActionDialog {
  readonly title: string;
  /** The button's words. */
  readonly yes: string;
  /** A warning over the fields. */
  readonly note?: string | undefined;
  /** An address the dialog shows as a link. */
  readonly link?: string | undefined;
  /** A long text read to its end, in place of the fields. */
  readonly body?: string | undefined;
  readonly fields: (values: FormValues) => readonly Field[];
  /** null: done, the dialog closes. Else it stays, and says the text when there is one. */
  readonly submit: (values: FormValues, acts: Acts) => Promise<string | null>;
}

/** The dialogs' defaults, the user's preferences (GlobalPrefs.dialogDefaults) on top. */
export interface Defaults {
  readonly flag: (dialog: string, field: string) => boolean;
  readonly word: (dialog: string, field: string) => string;
  /** A name with its spaces as the "reference input" preference says. */
  readonly refName: (text: string) => string;
}

const asText = (value: unknown): string => String(value);

const record = (value: unknown): Readonly<Record<string, unknown>> => (isRecord(value) ? value : {});

export function defaultsOf(preferences: unknown): Defaults {
  const saved = record(record(preferences)['dialogDefaults']);
  const builtIn: Readonly<Record<string, unknown>> = FORM_DEFAULTS;
  const read = (dialog: string, field: string): unknown => record(saved[dialog])[field] ?? record(builtIn[dialog])[field];
  const spaces = asText(saved['referenceInputSpaceSubstitution'] ?? FORM_DEFAULTS.referenceInputSpaceSubstitution);
  return {
    flag: (dialog, field) => read(dialog, field) === true,
    word: (dialog, field) => asText(read(dialog, field) ?? ''),
    refName: (text) => substituteSpaces(text.trim(), spaces),
  };
}

export const toggle = (id: string, label: string, value: boolean, help?: string): Field => ({ kind: 'switch', id, label, value, help });

export const textField = (id: string, label: string, value = '', multiline = false): Field => ({ kind: 'text', id, label, value, multiline });

export const choiceField = (id: string, label: string, value: string, choices: readonly (readonly [string, string])[]): Field => ({ kind: 'choice', id, label, value, choices: choices.map(([key, title]) => ({ id: key, title })) });

/** Whether a switch is on, among the values sent. */
export const ticked = (values: FormValues, id: string): boolean => values[id] === true;

/** What is written or chosen in a field. */
export const written = (values: FormValues, id: string): string => String(values[id] ?? '').trim();

/** The value a field has on screen before it is changed, for the fields that follow it. */
export const shownValue = (values: FormValues, id: string, byDefault: string | boolean): string | boolean => values[id] ?? byDefault;

/** One switch for each remote, as the desktop's list of tick boxes. */
export const remoteSwitches = (remotes: readonly string[], on: readonly string[]): Field[] => remotes.map((name) => toggle(`remote.${name}`, `Remote: ${name}`, on.includes(name)));

/** The remotes ticked, in their order. */
export const tickedRemotes = (values: FormValues, remotes: readonly string[]): string[] => remotes.filter((name) => ticked(values, `remote.${name}`));

/** The remote a push or a tag goes to until another is ticked: origin when there is one. */
export const firstRemote = (remotes: readonly string[]): string[] => (remotes.includes('origin') ? ['origin'] : remotes.slice(0, 1));

/** The name typed, with why git would refuse it; '' when it would not. */
export function namedBy(values: FormValues, defaults: Defaults): { name: string; invalid: string } {
  const name = defaults.refName(written(values, 'name'));
  return { name, invalid: refNameError(name) ?? '' };
}

/** One action of a dialog: closes it when it went through, else shows why. */
export async function runOnce(acts: Acts, actionId: string, params: Readonly<Record<string, unknown>>): Promise<string | null> {
  const why = await acts.run(actionId, params);
  return why || null;
}

/** Runs an action on what is checked out, unless that changed while the dialog was read. */
export async function onCheckout(acts: Acts, actionId: string, params: Readonly<Record<string, unknown>>): Promise<string | null> {
  return (await acts.moved()) || (await runOnce(acts, actionId, params));
}

/** The same action once for each set of params, as a push to several remotes: every failure is said. */
export async function runEach(acts: Acts, actionId: string, list: readonly Readonly<Record<string, unknown>>[]): Promise<string> {
  const failed: string[] = [];
  for (const params of list) {
    const why = await acts.run(actionId, params);
    if (why) failed.push(why);
  }
  return failed.join('\n');
}

/** Makes something under a name that is taken, after the yes to replace it: the desktop's offer. */
export async function replacing(acts: Acts, made: { make: () => Promise<string>; remove: () => Promise<string>; what: string; name: string }): Promise<string> {
  const why = await made.make();
  if (!/already exists/i.test(why)) return why;
  if (!(await acts.confirm(`Replace the ${made.what}?`, `A ${made.what} named "${made.name}" already exists. Replace it?`, 'Replace'))) return why;
  return (await made.remove()) || (await made.make());
}
