// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The choice of what old data to delete, as the fields of a form: how old, and a switch for each part.
import { OLD_DATA_AGES, OLD_DATA_PARTS, USUAL_AGE, oldPartLine, oldPartText } from '@axiboard/shared/maintenance-text';
import type { OldData, OldDataPart } from '@axiboard/shared/maintenance-types';
import { dayMonthsAgo } from '@axiboard/shared/old-data';
import type { Choice } from '../../ui/contract';
import type { Field, FormValues } from '../../ui/kit';

export interface OldForm {
  readonly months: number;
  /** The parts the user left out. */
  readonly left: readonly OldDataPart[];
}

export const NEW_FORM: OldForm = { months: USUAL_AGE, left: [] };

const AGE_CHOICES: readonly Choice[] = OLD_DATA_AGES.map(({ months, label }) => ({ id: String(months), title: label }));

export const formDay = (form: OldForm, now: Date): string => dayMonthsAgo(form.months, now);

/** `old` is null while the computer counts. */
export function formFields(form: OldForm, old: OldData | null, now: Date): Field[] {
  const parts = OLD_DATA_PARTS.map(({ part, label, hint }): Field => {
    const count = old ? oldPartText(part, old) : null;
    return { kind: 'switch', id: part, label: oldPartLine(label, count), help: hint, value: !form.left.includes(part) };
  });
  return [{ kind: 'choice', id: 'months', label: 'Older than', value: String(form.months), choices: AGE_CHOICES, help: `Before ${formDay(form, now)}` }, ...parts];
}

/** What the fields say once one of them changed. */
export function formFrom(values: FormValues): OldForm {
  return { months: Number(values['months']), left: OLD_DATA_PARTS.map(({ part }) => part).filter((part) => values[part] === false) };
}

/** The parts to delete: the ones not left out that have something that old, with the words of each. */
export function chosenParts(form: OldForm, old: OldData | null): { parts: OldDataPart[]; counts: string[] } {
  const chosen = OLD_DATA_PARTS.flatMap(({ part }) => {
    const count = old && !form.left.includes(part) ? oldPartText(part, old) : '';
    return count ? [{ part, count }] : [];
  });
  return { parts: chosen.map(({ part }) => part), counts: chosen.map(({ count }) => count) };
}
