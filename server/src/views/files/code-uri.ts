// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file and its URI, as a language server writes it: the server's computer is this one, which runs Linux.
import { fileURLToPath, pathToFileURL } from 'node:url';

export const uriOfPath = (path: string): string => pathToFileURL(path).href;

/** The path of a file: URI; '' for any other, as a server's own scheme, which no editor here can open. */
export function pathOfUri(uri: unknown): string {
  try {
    return fileURLToPath(String(uri));
  } catch {
    return '';
  }
}
