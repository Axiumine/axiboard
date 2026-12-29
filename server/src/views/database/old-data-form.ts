// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The choice of what old data to delete: how old, and which parts.
import { OLD_DATA_AGES, OLD_DATA_PARTS, USUAL_AGE, oldPartLine, oldPartText } from '@axiboard/shared/maintenance-text';
import type { OldData, OldDataPart } from '@axiboard/shared/maintenance-types';
import { dayMonthsAgo } from '@axiboard/shared/old-data';
import type { Choice } from '../../ui/contract';

export interface OldForm {
  readonly months: number;
  /** The parts the user left out. */
  readonly left: readonly OldDataPart[];
}

export interface PartLine {
  readonly part: OldDataPart;
  readonly line: string;
  readonly help: string;
  readonly checked: boolean;
  readonly disabled: boolean;
}

export const NEW_FORM: OldForm = { months: USUAL_AGE, left: [] };

export const AGE_CHOICES: readonly Choice[] = OLD_DATA_AGES.map(({ months, label }) => ({ id: String(months), title: label }));

export const withAge = (form: OldForm, id: string): OldForm => ({ ...form, months: Number(id) });

export const formDay = (form: OldForm, now: Date): string => dayMonthsAgo(form.months, now);

export function togglePart(form: OldForm, part: OldDataPart): OldForm {
  const left = form.left.includes(part) ? form.left.filter((one) => one !== part) : [...form.left, part];
  return { ...form, left };
}

/** `old` is null while the computer counts. */
export function partLines(form: OldForm, old: OldData | null, busy: boolean): PartLine[] {
  return OLD_DATA_PARTS.map(({ part, label, hint }) => {
    const count = old ? oldPartText(part, old) : null;
    return { part, help: hint, line: oldPartLine(label, count), checked: !form.left.includes(part) && count !== '', disabled: busy || count === '' };
  });
}

/** The parts to delete: the ones not left out that have something that old, with the words of each. */
export function chosenParts(form: OldForm, old: OldData | null): { parts: OldDataPart[]; counts: string[] } {
  const chosen = OLD_DATA_PARTS.flatMap(({ part }) => {
    const count = old && !form.left.includes(part) ? oldPartText(part, old) : '';
    return count ? [{ part, count }] : [];
  });
  return { parts: chosen.map(({ part }) => part), counts: chosen.map(({ count }) => count) };
}
