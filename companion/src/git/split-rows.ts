// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A diff's lines side by side, as the desktop's split view lays them: what was removed on the left, what was added on the
// right, the lines of a change paired in their order.
import type { DiffLine } from './model';

export type SplitRow = { kind: 'both'; line: DiffLine } | { kind: 'pair'; left: DiffLine | null; right: DiffLine | null };

export function splitRows(lines: readonly DiffLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let removed: DiffLine[] = [];
  let added: DiffLine[] = [];
  const flush = () => {
    for (let i = 0; i < Math.max(removed.length, added.length); i++) rows.push({ kind: 'pair', left: removed[i] ?? null, right: added[i] ?? null });
    removed = [];
    added = [];
  };
  for (const line of lines) {
    if (line.kind === 'del') {
      // A removal after additions starts another change.
      if (added.length) flush();
      removed.push(line);
    } else if (line.kind === 'add') added.push(line);
    else {
      flush();
      rows.push(line.kind === 'context' ? { kind: 'pair', left: line, right: line } : { kind: 'both', line });
    }
  }
  flush();
  return rows;
}
