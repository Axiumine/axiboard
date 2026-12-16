// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { localFileRedirect } from '@/files/incoming';

/**
 * Every URL the app is opened with, before the router reads it: a Markdown file
 * another app opened Axiboard with (content:// on Android, file:// on iOS)
 * goes to the local file screen; an axiboard:// pairing link and anything else
 * go on as they are.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  return localFileRedirect(path) ?? path;
}
