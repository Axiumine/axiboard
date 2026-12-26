// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Fields of an answer nobody promised: a missing or odd one is null or empty, never an error.

import { isList } from '../../common/unknown-values';

const textOf = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);
const numberOf = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
/** The program writes seconds since 1970. */
const timeOf = (value: unknown): number | null => {
  const seconds = numberOf(value);
  return seconds === null ? null : seconds * 1000;
};
const listOf = (value: unknown): unknown[] => (isList(value) ? value : []);
const textsOf = (value: unknown): string[] => listOf(value).filter((item): item is string => typeof item === 'string');

export { textOf, numberOf, timeOf, listOf, textsOf };
