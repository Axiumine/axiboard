// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The diff of one file as git writes it, from the lines of its one hunk. The names end in .unknown: nothing highlights.

export function diffOf(path: string, lines: readonly string[]): string {
  const before = lines.filter((line) => !line.startsWith('+')).length;
  const after = lines.filter((line) => !line.startsWith('-')).length;
  return `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1,${before} +1,${after} @@\n${lines.join('\n')}\n`;
}
