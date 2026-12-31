// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the texts of an agent's memory, skills and actions are read before they are kept: what a window or a session
// sends is cleaned of what could pass for something else, and of secrets.

import { Refusal } from '../session-control-messages';
import { maskSecrets as maskAll } from './ask-prompt';

/** Characters that are not seen: controls (but tab and new line), format marks, private use, halves of a pair and the line separators. */
const UNSEEN = /(?![\t\n])[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}]/gu;

/** The secrets known by their shape and private keys, replaced, as in what is quoted to an agent. */
export const maskSecrets = (text: string): string => maskAll(text).text;

/** One line: no new line and nothing unseen, so that an entry cannot write a part of the context of its own. */
export const oneLine = (text: string): string => text.replace(/\s+/g, ' ').replace(UNSEEN, '').trim();

/** A text of many lines as it was written, with its new lines alike and without the halves of a pair. */
export const manyLines = (text: string): string => text.replace(/\r\n?/g, '\n').replace(/\p{Cs}/gu, '');

/** A text of many lines, without what is not seen. */
export const seenText = (text: string): string => manyLines(text).replace(UNSEEN, '');

/** What two texts that say the same thing have in common. */
export const sameWords = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** A text a window or a session must give, as `clean` leaves it: not empty, and no longer than `max`. */
export function textOf(value: unknown, what: string, { max, clean = oneLine }: { max: number; clean?: (text: string) => string }): string {
  if (typeof value !== 'string') throw new Refusal(`The ${what} must be a text.`);
  const text = clean(value);
  if (!text.trim()) throw new Refusal(`The ${what} is empty.`);
  if (text.length > max) throw new Refusal(`The ${what} is too long: ${max} characters at most.`);
  return text;
}
