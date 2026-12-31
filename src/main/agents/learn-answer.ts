// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The answer of a model, read only as JSON and checked field by field: what does not fit is left out, and an answer
// that is not of the shape at all is refused with a sentence for the user.

import { fieldsOf, isList } from '../../common/unknown-values';
import { Refusal } from '../session-control-messages';
import { maskSecrets, oneLine, seenText } from './knowledge-text';

const UNREADABLE = 'The answer was not in the expected form. Ask again, or ask another CLI.';

/** The one object of the answer, with or without a fence or words around it. */
export function jsonIn(answer: string): Record<string, unknown> {
  const from = answer.indexOf('{');
  const to = answer.lastIndexOf('}');
  if (from < 0 || to < from) throw new Refusal(UNREADABLE);
  try {
    return fieldsOf(JSON.parse(answer.slice(from, to + 1)));
  } catch {
    throw new Refusal(UNREADABLE);
  }
}

/** The list of a field, its first `most` items. */
export function itemsOf(value: unknown, most: number): unknown[] {
  if (!isList(value)) throw new Refusal(UNREADABLE);
  return value.slice(0, most);
}

/** One line of at most `most` characters, secrets masked; '' for anything else. */
export function lineOf(value: unknown, most: number): string {
  return typeof value === 'string' ? oneLine(maskSecrets(value)).slice(0, most).trim() : '';
}

/** A text of many lines, the same way, without what is not seen: it goes to a field the user reads and saves. */
export function blockOf(value: unknown, most: number): string {
  return typeof value === 'string' ? seenText(maskSecrets(value)).slice(0, most).trim() : '';
}

/** A text the answer must have. */
export const unreadable = (): Refusal => new Refusal(UNREADABLE);

export function needed(text: string): string {
  if (!text) throw unreadable();
  return text;
}
