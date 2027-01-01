// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The choice of what old data to delete, as the fields of a form: how old, or a day of one's own, and a switch for each
// part.
import { OLD_DATA_AGES, OLD_DATA_PARTS, USUAL_AGE, oldPartLine, oldPartText } from '@axiboard/shared/maintenance-text';
import type { OldData, OldDataPart } from '@axiboard/shared/maintenance-types';
import { dayMonthsAgo, dayText, newestDay } from '@axiboard/shared/old-data';
import type { Choice } from '../../ui/contract';
import type { Field, FormValues } from '../../ui/kit';

export interface OldForm {
  /** Null for "A day…". */
  readonly months: number | null;
  /** The day written under "A day…"; null until something is. */
  readonly own: string | null;
  /** The parts the user left out. */
  readonly left: readonly OldDataPart[];
}

export const NEW_FORM: OldForm = { months: USUAL_AGE, own: null, left: [] };

const OWN_DAY = 'day';
const AGE_CHOICES: readonly Choice[] = [...OLD_DATA_AGES.map(({ months, label }) => ({ id: String(months), title: label })), { id: OWN_DAY, title: 'A day…' }];

/** The day what is from before goes; a day of one's own starts at the usual age. */
export const formDay = (form: OldForm, now: Date): string => (form.months === null ? (form.own ?? dayMonthsAgo(USUAL_AGE, now)) : dayMonthsAgo(form.months, now));

/** A day there is: the 30th of February, which Date takes for a day of March, is none. */
const isDay = (text: string): boolean => dayText(new Date(`${text}T00:00:00`)) === text;

/** What is wrong with the day written; '' for nothing. The last days are never deleted. */
export function dayProblem(form: OldForm, now: Date): string {
  const day = formDay(form, now);
  const newest = newestDay(now);
  return isDay(day) && day <= newest ? '' : `Write a day as YYYY-MM-DD, no later than ${newest}.`;
}

/** `old` is null while the computer counts. */
export function formFields(form: OldForm, old: OldData | null, now: Date): Field[] {
  const parts = OLD_DATA_PARTS.map(({ part, label, hint }): Field => {
    const count = old ? oldPartText(part, old) : null;
    return { kind: 'switch', id: part, label: oldPartLine(label, count), help: hint, value: !form.left.includes(part) };
  });
  const value = form.months === null ? OWN_DAY : String(form.months);
  const age: Field = { kind: 'choice', id: 'months', label: 'Older than', value, choices: AGE_CHOICES, help: dayProblem(form, now) || `Before ${formDay(form, now)}` };
  const day: Field = { kind: 'text', id: 'day', label: 'Before', value: formDay(form, now), help: 'YYYY-MM-DD' };
  return [age, ...(form.months === null ? [day] : []), ...parts];
}

/** What the fields say once one of them changed. */
export function formFrom(values: FormValues): OldForm {
  const own = values['months'] === OWN_DAY;
  const written = values['day'];
  const left = OLD_DATA_PARTS.map(({ part }) => part).filter((part) => values[part] === false);
  return { months: own ? null : Number(values['months']), own: typeof written === 'string' ? written : null, left };
}

/** The parts to delete: the ones not left out that have something that old, with the words of each. */
export function chosenParts(form: OldForm, old: OldData | null): { parts: OldDataPart[]; counts: string[] } {
  const chosen = OLD_DATA_PARTS.flatMap(({ part }) => {
    const count = old && !form.left.includes(part) ? oldPartText(part, old) : '';
    return count ? [{ part, count }] : [];
  });
  return { parts: chosen.map(({ part }) => part), counts: chosen.map(({ count }) => count) };
}
