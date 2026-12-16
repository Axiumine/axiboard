// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A Markdown file another app opens Axiboard with arrives as a URL the router
// would not know: content://… on Android, file://…/Inbox/… or the file itself
// on iOS. It goes to the local file screen instead (+native-intent.tsx). At a
// cold start the router can miss it: the app then opens the launch document
// itself (app/_layout.tsx), unless the screen already did.

const LOCAL_FILE = /^(content|file):\/\//i;
const RECENT_MS = 5000;

const opened = new Map<string, number>();

/** The local file screen for `uri`. */
export function localFileHref(uri: string): string {
  return `/local-file?uri=${encodeURIComponent(uri)}`;
}

/** Where the router goes for a URL it is handed: the local file screen for a file, null for anything else. */
export function localFileRedirect(path: string): string | null {
  return LOCAL_FILE.test(path) ? localFileHref(path) : null;
}

/** The local file screen opened `uri` at `now`. */
export function noteOpened(uri: string, now: number): void {
  opened.set(uri, now);
}

/** Whether the local file screen opened `uri` in the last few seconds. */
export function openedRecently(uri: string, now: number): boolean {
  const at = opened.get(uri);
  return at !== undefined && now - at <= RECENT_MS;
}
