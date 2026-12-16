// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { loadPrefs, savePrefs } from '@/store/prefs';

// Markdown opens formatted until Raw is chosen; then the last choice holds, for
// the computer's files, Claude's plans and the files of this phone alike (as
// on the computer, which keeps it as markdownPreviewMode).

export const MARKDOWN_RAW_PREF = 'markdownRaw';

/** Raw or formatted when a Markdown file opens: a search result's line always opens raw, where lines are lines. */
export function initialRaw(line?: number): boolean {
  if (line) return true;
  return loadPrefs()[MARKDOWN_RAW_PREF] === true;
}

export function rememberRaw(raw: boolean): void {
  savePrefs({ [MARKDOWN_RAW_PREF]: raw });
}
