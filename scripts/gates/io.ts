// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/*
 * What the gate scripts (scripts/check-*.ts, scripts/typecheck.ts) share: where they write, and the order they list
 * in. docs/quality-gates.md has the gates.
 */

interface Io {
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
}

const STDIO: Io = {
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
};

/** Codepoint order: the same order on every machine and locale. */
function byCodePoint(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export { byCodePoint, STDIO };
export type { Io };
