// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A list of lines under a title, as an export or an import says what it found; nothing when there is none. And the names
// of what a yes of theirs writes.
import type { Line } from '../../ui/styled-lines';

export function titled(title: string, lines: readonly string[], tone: 'warning' | 'muted'): Line[] {
  return lines.length ? [{ text: title, tone, strong: true }, ...lines.map((text) => ({ text: `  ${text}`, tone }))] : [];
}

const NAMED = 12;

/** The names for the dialog of a yes, which must fit a small screen: the page behind it has them all. */
export const namesOf = (names: readonly string[]): string => (names.length > NAMED ? `${names.slice(0, NAMED).join(', ')} and ${names.length - NAMED} more` : names.join(', '));
