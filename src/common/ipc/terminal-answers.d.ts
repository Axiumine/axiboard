// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What main answers the terminal's calls of window.api (types.d.ts).

/** What main resolves a file reference of a terminal to (shared/src/terminal-links.ts FileTarget, which this file does not import); `choices` when several files fit, `url` for a web link. */
export interface TerminalFileTarget {
  filePath?: string;
  line?: number;
  column?: number;
  label?: string;
  choices?: TerminalFileTarget[];
  url?: string;
}
