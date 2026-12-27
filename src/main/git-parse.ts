// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-parse.ts — what `git status` and `git diff --shortstat` print, as data.

/** What one entry of `git status --porcelain=v1 -z` says about a path. */
type ChangeStatus = 'modified' | 'conflicted' | 'untracked' | 'renamed' | 'deleted' | 'added';
interface PorcelainChange {
  path: string;
  oldPath: string | null;
  code: string;
  status: ChangeStatus;
  indexStatus: string;
  worktreeStatus: string;
  staged: boolean;
}
interface ShortStat {
  insertions: number;
  deletions: number;
}

const CONFLICT_CODES = new Set<string>(['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU']);

/** What a status code says about a path. */
function statusOf(code: string): ChangeStatus {
  if (CONFLICT_CODES.has(code)) return 'conflicted';
  if (code === '??') return 'untracked';
  if (/[RC]/.test(code)) return 'renamed';
  if (code.includes('D')) return 'deleted';
  if (code.includes('A')) return 'added';
  return 'modified';
}

/** Parse `git status --porcelain=v1 -z` without losing unusual filenames. */
function parsePorcelain(output: string | null | undefined): PorcelainChange[] {
  const records = (output || '').split('\0');
  const changes: PorcelainChange[] = [];
  for (let i = 0; i < records.length; i += 1) {
    const record = records[i];
    if (!record || record.length < 3) continue;
    const code = record.slice(0, 2);
    const indexStatus = code.charAt(0);
    let oldPath: string | null = null;
    // With -z, a rename/copy is the destination followed by a second,
    // NUL-terminated source pathname.
    if (/[RC]/.test(code) && i + 1 < records.length) oldPath = records[++i] || null;
    changes.push({
      path: record.slice(3),
      oldPath,
      code,
      status: statusOf(code),
      indexStatus,
      worktreeStatus: code.charAt(1),
      staged: indexStatus !== ' ' && indexStatus !== '?',
    });
  }
  return changes;
}

/** The number in front of `word` in one part of a `--shortstat` line ("5 insertions(+)"), 0 when there is none. */
function countOf(text: string, word: string): number {
  return Number.parseInt(text.split(',').find((part) => part.includes(word)) ?? '', 10) || 0;
}

function parseShortStat(output: string | null | undefined): ShortStat {
  const text = output || '';
  return { insertions: countOf(text, ' insertion'), deletions: countOf(text, ' deletion') };
}

export { parsePorcelain, parseShortStat, statusOf };
export type { ChangeStatus, PorcelainChange, ShortStat };
