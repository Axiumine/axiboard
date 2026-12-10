// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The renderer's file icons: shared's fileIconHtml with the desktop's theme
// (file-icon-theme.generated.ts) bound by import. The shared module falls back to a
// global FILE_ICON_THEME when no theme is given, and nothing publishes that global any
// more (R23g): every renderer view gets its icons from here, never from the shared
// module directly.
import { fileIconHtml as sharedFileIconHtml } from '../../../shared/src/file-icons';
import type { FileIconHtmlOptions } from '../../../shared/src/file-icons';
import { FILE_ICON_THEME } from './file-icon-theme.generated';

/** An <img> of the file's (or folder's, with { dir, open }) icon in the desktop's theme. */
export function fileIconHtml(name: string | null | undefined, opts: FileIconHtmlOptions = {}): string {
  return sharedFileIconHtml(name, { ...opts, theme: opts.theme !== undefined ? opts.theme : FILE_ICON_THEME });
}
