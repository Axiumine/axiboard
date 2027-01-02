// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// fields.ts — small checks of a value, put together into the check of a whole element. Each says what is wrong in words an
// agent can act on, or null. A field that no check names is left alone: a newer version may have put it there.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

/** What is wrong with `value`, which is called `at` where it stands; null when nothing is. */
type Check = (value: unknown, at: string) => string | null;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const number =
  (least: number, most: number): Check =>
  (value, at) =>
    typeof value === 'number' && Number.isFinite(value) && value >= least && value <= most ? null : `${at} must be a number from ${least} to ${most}`;

const string =
  (most: number, least = 0): Check =>
  (value, at) => {
    if (typeof value !== 'string') return `${at} must be text`;
    if (value.length < least) return `${at} must not be empty`;
    return value.length > most ? `${at} must be at most ${most} characters` : null;
  };

const oneOf =
  (...words: readonly string[]): Check =>
  (value, at) =>
    typeof value === 'string' && words.includes(value) ? null : `${at} must be one of: ${words.join(', ')}`;

/** A mark that is there or is not: `true`, never false. */
const flag: Check = (value, at) => (value === true ? null : `${at} can only be true, or left out`);

const either =
  (said: string, ...checks: readonly Check[]): Check =>
  (value, at) =>
    checks.some((check) => check(value, at) === null) ? null : `${at} must be ${said}`;

const listOf =
  (check: Check, most: number): Check =>
  (value, at) => {
    if (!Array.isArray(value)) return `${at} must be a list`;
    if (value.length > most) return `${at} must have at most ${most} items`;
    for (const [index, item] of value.entries()) {
      const wrong = check(item, `${at}[${index}]`);
      if (wrong) return wrong;
    }
    return null;
  };

/** A list of as many values as there are checks. */
const tuple =
  (...checks: readonly Check[]): Check =>
  (value, at) => {
    if (!Array.isArray(value) || value.length !== checks.length) return `${at} must be a list of ${checks.length}`;
    for (const [index, check] of checks.entries()) {
      const wrong = check(value[index], `${at}[${index}]`);
      if (wrong) return wrong;
    }
    return null;
  };

/** An object with the fields of `needed`, and those of `also` where they are there. */
const record =
  (needed: Readonly<Record<string, Check>>, also: Readonly<Record<string, Check>> = {}): Check =>
  (value, at) => {
    if (!isRecord(value)) return `${at} must be an object`;
    for (const [name, check] of Object.entries(needed)) {
      const wrong = value[name] === undefined ? `${at}.${name} is missing` : check(value[name], `${at}.${name}`);
      if (wrong) return wrong;
    }
    for (const [name, check] of Object.entries(also)) {
      const wrong = value[name] === undefined ? null : check(value[name], `${at}.${name}`);
      if (wrong) return wrong;
    }
    return null;
  };

export type { Check };
export { either, flag, isRecord, listOf, number, oneOf, record, string, tuple };
