// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What an agent sends to update_workboard and read_workboard, looked at by hand: each refusal says what to write instead,
// which a schema cannot say.
import { COLORS, PLAIN, isColor } from '../../../shared/src/workboard/colors';
import { isRecord } from '../../../shared/src/workboard/fields';
import { LIMITS } from '../../../shared/src/workboard/limits';
import type { Point } from '../../../shared/src/workboard/types';
import { WorkboardError } from './error';

export type Args = Readonly<Record<string, unknown>>;

export const fail = (message: string): never => {
  throw new WorkboardError(message);
};

/** Refuses a field that the form does not have. */
export function only(args: Args, allowed: readonly string[], what: string): void {
  const extra = Object.keys(args).filter((name) => !allowed.includes(name) && args[name] !== undefined && args[name] !== null);
  const unknown = extra.map((name) => JSON.stringify(name)).join(', ');
  if (extra.length > 0) fail(`${what} has no field ${unknown}. It takes: ${allowed.join(', ')}.`);
}

export const record = (value: unknown, what: string): Args => (isRecord(value) ? value : fail(`${what} must be an object.`));

export const word = (value: unknown, what: string): string => (typeof value === 'string' && value !== '' ? value : fail(`${what} must be a text.`));

export function oneOf<T extends string>(value: unknown, words: readonly T[], what: string): T {
  return words.find((one) => one === value) ?? fail(`${what} must be one of: ${words.join(', ')}.`);
}

/** A list of ids; a single one is taken as a list of one. */
export function idList(value: unknown, what: string): string[] {
  const list: unknown[] = Array.isArray(value) ? value : [value];
  return list.length > 0 ? list.map((one) => word(one, `each of ${what}`)) : fail(`${what} must be a list of ids, not empty.`);
}

const isNumberIn = (value: unknown, least: number, most: number): value is number => typeof value === 'number' && Number.isFinite(value) && value >= least && value <= most;

export function point(value: unknown, what: 'at' | 'size'): Point {
  const [least, most] = what === 'at' ? [-LIMITS.reach, LIMITS.reach] : [LIMITS.smallest, LIMITS.side];
  const [a, b] = Array.isArray(value) && value.length === 2 ? (value as unknown[]) : [];
  if (isNumberIn(a, least, most) && isNumberIn(b, least, most)) return [a, b];
  const form = what === 'at' ? '[x, y]' : '[width, height]';
  return fail(`"${what}" must be ${form}, numbers from ${least} to ${most}.`);
}

/** The colour given, or `or` when none was. */
export function colorOf(value: unknown, or: string): string {
  if (value === undefined || value === null) return or;
  return isColor(value) ? value : fail(`"color" must be one of: ${[...COLORS, ...PLAIN].join(', ')}, or #rrggbb.`);
}
