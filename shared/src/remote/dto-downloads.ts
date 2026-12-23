// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the computer answers when a paired device asks it to write a file to download (remote-downloads.ts).

/** Ready to be read with read-download-chunk, or why there is no file. */
export type PreparedDownload =
  | { ok: true; download: string; name: string; size: number }
  | { ok: false; error: string; code?: string };
