// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the settings table holds of the fixers: `mergeQueueFixes:<repository>`, by rejected entry, what was tried for it,
// kept by repository so that projects that share one never start two.

import { fieldsOf } from '../../common/unknown-values';
import type { SettingsStore } from './settings';

export interface FixRecord {
  /** Fixers started for this commit, or for the ones it took the place of. */
  attempts: number;
  /** `name@squad` of the fixer put on this entry. */
  owner: string | null;
  at: number;
  /** When a fixer last could not start. */
  failedAt: number | null;
  /** What the user was last told of it. */
  told: string | null;
}

const KEY = 'mergeQueueFixes:';

const numberOf = (value: unknown): number | null => (typeof value === 'number' ? value : null);
const textOf = (value: unknown): string | null => (typeof value === 'string' ? value : null);

function recordOf(value: unknown): FixRecord {
  const { attempts, owner, at, failedAt, told } = fieldsOf(value);
  return { attempts: numberOf(attempts) ?? 0, owner: textOf(owner), at: numberOf(at) ?? 0, failedAt: numberOf(failedAt), told: textOf(told) };
}

export function readFixes(store: SettingsStore, repository: string): Map<string, FixRecord> {
  return new Map(Object.entries(fieldsOf(store.getSetting(KEY + repository))).map(([id, value]) => [id, recordOf(value)]));
}

export function saveFixes(store: SettingsStore, repository: string, fixes: Map<string, FixRecord>): void {
  store.setSetting(KEY + repository, Object.fromEntries(fixes));
}

/** Writes some of what is known of an entry, keeping the rest. */
export function noteFix(store: SettingsStore, repository: string, entryId: string, change: Partial<FixRecord>): void {
  const fixes = readFixes(store, repository);
  saveFixes(store, repository, fixes.set(entryId, { ...recordOf(fixes.get(entryId)), ...change }));
}
