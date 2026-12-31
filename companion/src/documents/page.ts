// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/** The app's side of the pages that show a PDF or a presentation (scripts/document-page/shell.ts). */

/** How much of the file goes into the page with one call. */
const PIECE = 512 * 1024;

export type DocumentMessage = { type: 'ready' } | { type: 'shown'; pages: number } | { type: 'failed'; message: string };

/** The scripts that hand the file (base64) to the page, one after the other. */
export function fileScripts(base64: string): string[] {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(base64)) throw new Error('Not a file');
  const pieces = Array.from({ length: Math.ceil(base64.length / PIECE) }, (_, i) => `window.ax.add("${base64.slice(i * PIECE, (i + 1) * PIECE)}");true;`);
  return [...pieces, 'window.ax.open();true;'];
}

/** A message from the page, or null for anything that is not one. */
export function documentMessage(data: string): DocumentMessage | null {
  let message: any;
  try {
    message = JSON.parse(data);
  } catch {
    return null;
  }
  if (message?.type === 'ready') return { type: 'ready' };
  if (message?.type === 'shown' && Number.isInteger(message.pages)) return { type: 'shown', pages: message.pages };
  return message?.type === 'failed' && typeof message.message === 'string' ? { type: 'failed', message: message.message.slice(0, 200) } : null;
}
