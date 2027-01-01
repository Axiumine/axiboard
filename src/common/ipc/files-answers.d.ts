// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What main answers the calls of window.api (types.d.ts) that the Files tab and the session file panel make.
import type { OpenedFiles } from '../../../shared/src/files-sections';

/** A change of the opened files asked of main: the lists after it. */
export type OpenedFilesAnswer = OpenedFiles | null | undefined;

/** Files dropped into the app: the lists with them in, those added, and those refused with why. */
export type AddedFilesAnswer = (OpenedFiles & { added?: string[]; rejected?: { filePath: string; reason: string }[] }) | null | undefined;

/** A file with unsaved changes (file-drafts.ts, list-drafts). */
export interface DraftAnswer {
  filePath: string;
  updatedAt: number;
  exists: boolean;
  unreachable?: boolean;
}

/** A change the CLI asks to have reviewed (the MCP openDiff tool). */
export interface McpDiffData {
  tabName?: string;
  oldFilePath: string;
  oldContent: string;
  /** The sha1 of what oldContent was read from: saving the diff writes only over that file unasked. */
  oldVersion?: string;
  newContent: string;
}
