// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the header of a file's diff says in words, and what the side of a changed file is called, as the Changes view
// names them.
//
// Shared with the desktop app and Axiboard Server: no DOM, no Node.
import type { ParsedDiff } from './git-diff-model';

/** The words of one header line; '' for a line that says nothing to a reader. */
function wordsOf(line: string): string {
  if (line.startsWith('new file mode')) return 'New file';
  if (line.startsWith('deleted file mode')) return 'Deleted file';
  if (line.startsWith('rename from ')) return `Renamed from ${line.slice(12)}`;
  if (line.startsWith('old mode ')) return `Mode ${line.slice(9)}`;
  return line.startsWith('new mode ') ? `→ ${line.slice(9)}` : '';
}

/** New, deleted, renamed, mode changed, binary: '' when the diff says none of it. */
function diffNote(parsed: ParsedDiff | null | undefined): string {
  if (!parsed) return '';
  const header = new Set(parsed.header);
  const notes = parsed.lines
    .filter((_line, index) => header.has(index))
    .map(wordsOf)
    .filter(Boolean);
  if (parsed.binary) notes.push('Binary file');
  return notes.join(' · ');
}

/** What stands beside the name of a file whose diff is shown. */
function diffSideLabel(side: 'merge' | 'staged' | 'unstaged', change: { readonly status: string }): string {
  if (side === 'merge') return 'Merge conflict';
  if (side === 'staged') return 'Staged';
  return change.status === 'untracked' ? 'Untracked' : 'Unstaged';
}

export { diffNote, diffSideLabel };
