// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A unified diff of several files, one piece for each: OpenTUI draws one file at a time.

export interface FileDiffPart {
  /** The file the piece is about; '' when the diff does not say. */
  readonly path: string;
  readonly diff: string;
}

const pathOf = (part: string): string => {
  const named = /^\+\+\+ (?:b\/)?([^\t\n]+)/m.exec(part)?.[1];
  if (named && named !== '/dev/null') return named;
  const old = /^--- (?:a\/)?([^\t\n]+)/m.exec(part)?.[1];
  if (old && old !== '/dev/null') return old;
  return /^diff --git a\/.+ b\/(.+)$/m.exec(part)?.[1] ?? '';
};

export function splitDiff(diff: string): FileDiffPart[] {
  if (!diff.trim()) return [];
  const starts = /^diff --git /m.test(diff) ? /^(?=diff --git )/m : /^(?=--- [^\n]*\n\+\+\+ )/m;
  return diff
    .split(starts)
    .filter((part) => part.trim())
    .map((part) => ({ path: pathOf(part), diff: part }));
}
