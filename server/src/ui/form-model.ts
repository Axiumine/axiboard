// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The fields of a form and their values.
import type { Choice } from './contract';

interface Named {
  readonly id: string;
  readonly label: string;
  /** A line under the field. */
  readonly help?: string | undefined;
}

export type Field =
  | (Named & { readonly kind: 'text'; readonly value: string; readonly secret?: boolean | undefined; readonly multiline?: boolean | undefined; readonly placeholder?: string | undefined })
  | (Named & { readonly kind: 'choice'; readonly value: string; readonly choices: readonly Choice[] })
  | (Named & { readonly kind: 'switch'; readonly value: boolean });

export type FormValues = Readonly<Record<string, string | boolean>>;

export const valuesOf = (fields: readonly Field[]): FormValues => Object.fromEntries(fields.map((field) => [field.id, field.value]));

/** The choice `by` steps from the current one, around the ends; a disabled one is passed over. */
export function nextChoice(choices: readonly Choice[], current: string, by: 1 | -1): string {
  const open = choices.filter((choice) => !choice.disabled);
  const at = open.findIndex((choice) => choice.id === current);
  const next = open[at < 0 ? 0 : (at + by + open.length) % open.length];
  return next?.id ?? current;
}
