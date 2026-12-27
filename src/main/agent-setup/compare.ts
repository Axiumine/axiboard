// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What changed in a file of a project's agent setup, from the fingerprints of
// its entries: nothing here sees what a file says.
import crypto from 'crypto';

/** One thing a file says: the keyed fingerprint of the original, its line, and its text with the secrets out (none for a script). */
export interface SetupEntry {
  h: string;
  n: number;
  t?: string;
}

export interface SetupLine {
  sign: '+' | '-' | '~';
  line: number;
  text?: string;
}

export interface SetupChange {
  status: 'added' | 'removed' | 'changed';
  reordered: boolean;
  lines: SetupLine[];
}

/** One text for a version of a file: its entries in their order. A file that is not there has none. */
export function fingerprint(entries: readonly SetupEntry[]): string {
  return crypto
    .createHash('sha256')
    .update(entries.map((entry) => entry.h).join('\n'))
    .digest('hex');
}

/** The entries of `from` that `other` does not have, each of them counted once. */
function missingIn(from: readonly SetupEntry[], other: readonly SetupEntry[]): SetupEntry[] {
  const left = new Map<string, number>();
  for (const { h } of other) left.set(h, (left.get(h) ?? 0) + 1);
  return from.filter(({ h }) => {
    const count = left.get(h) ?? 0;
    left.set(h, count - 1);
    return count <= 0;
  });
}

const lineOf = (sign: SetupLine['sign'], { n, t }: SetupEntry): SetupLine => ({ sign, line: n, ...(t === undefined ? {} : { text: t }) });

/** A line taken out and one put in that read the same are one line whose hidden value changed. */
function linesOf(removed: SetupEntry[], added: SetupEntry[]): SetupLine[] {
  const gone = [...removed];
  const kept = added.map((entry) => {
    const same = entry.t === undefined ? -1 : gone.findIndex((old) => old.t === entry.t);
    if (same >= 0) gone.splice(same, 1);
    return lineOf(same >= 0 ? '~' : '+', entry);
  });
  return [...gone.map((entry) => lineOf('-', entry)), ...kept];
}

function statusOf(base: readonly SetupEntry[], current: readonly SetupEntry[]): SetupChange['status'] {
  if (!base.length) return 'added';
  return current.length ? 'changed' : 'removed';
}

/** What makes `current` differ from the version that was accepted, or null when nothing does. */
export function compareEntries(base: readonly SetupEntry[], current: readonly SetupEntry[]): SetupChange | null {
  if (fingerprint(base) === fingerprint(current)) return null;
  const lines = linesOf(missingIn(base, current), missingIn(current, base));
  return { status: statusOf(base, current), reordered: !lines.length, lines };
}
