// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// same.ts — whether two values hold the same, as JSON would: a field that is undefined is one that is not there.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { isRecord } from './fields';

const filled = (value: Record<string, unknown>): string[] => Object.keys(value).filter((name) => value[name] !== undefined);

function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, index) => same(item, b[index]));
  if (!isRecord(a) || !isRecord(b)) return false;
  const names = filled(a);
  return names.length === filled(b).length && names.every((name) => same(a[name], b[name]));
}

export { same };
