// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the goldens of the project flows (project-flows.fixtures.ts) keep of a value.
import { isCollection } from '../read';

/** A value as a golden keeps it: functions become '[fn]', Maps and Sets lists. */
export function plainValue(value: unknown): unknown {
  // Nothing is written for what JSON has no form of, though its type says text.
  const text: unknown = JSON.stringify(value, (_key, v: unknown) => {
    if (typeof v === 'function') return '[fn]';
    if (isCollection(v)) return [...v];
    return v;
  });
  const copy: unknown = JSON.parse(typeof text === 'string' ? text : 'null');
  return copy;
}
