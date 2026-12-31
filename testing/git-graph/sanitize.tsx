// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A result of the Git Graph's state and data tests as data that two implementations can be compared by.
import { fieldsIn, isList } from '../../src/common/unknown-values';
import { isMap, isSet } from './kit';

/** Replace functions (and DOM nodes) by markers so results can be compared. */
/** A field of the menus' ctx added after the legacy recording: left out of what is compared, as a key and in a list of keys. */
const isLaterField = (name: unknown): boolean => name === 'branchName';

export function sanitize(value: unknown, seen = new WeakSet<object>()): unknown {
  if (typeof value === 'function') return '[fn]';
  if (!value || typeof value !== 'object') return value;
  if (value instanceof Node) return value;
  if (seen.has(value)) return '[cycle]';
  seen.add(value);
  if (isMap(value)) return new Map([...value].map(([k, v]) => [k, sanitize(v, seen)]));
  if (isSet(value)) return new Set([...value].map((v) => sanitize(v, seen)));
  if (isList(value)) return value.filter((v) => !isLaterField(v)).map((v) => sanitize(v, seen));
  return Object.fromEntries(
    Object.entries(fieldsIn(value))
      .filter(([k]) => !isLaterField(k))
      .map(([k, v]) => [k, sanitize(v, seen)]),
  );
}
