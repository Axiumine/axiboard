// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files a page of a project may have: the rules are the computer's own for its previews (src/main/preview-assets.ts).
import { projectFile, readPieces } from '@/files/download';
import { request } from '@/store/connection';

const TYPES: Readonly<Record<string, string>> = {
  html: 'text/html',
  htm: 'text/html',
  js: 'text/javascript',
  mjs: 'text/javascript',
  css: 'text/css',
  json: 'application/json',
  csv: 'text/csv',
  txt: 'text/plain',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  mp3: 'audio/mpeg',
  mp4: 'video/mp4',
  webm: 'video/webm',
};
/** The most of one file, as for the computer's previews. */
const MAX_BYTES = 32 * 1024 * 1024;

export type Asset = { type: string; pieces: string[] };

/** The type of a file a page may have, or null: never a hidden one (`.env`, `.git`), nor one that is not of the web. */
export function assetType(path: string): string | null {
  const parts = path.split(/[\\/]/);
  if (parts.some((part) => part === '' || part.startsWith('.'))) return null;
  return TYPES[/\.([^.]+)$/.exec(path)?.[1]?.toLowerCase() ?? ''] ?? null;
}

export const isPage = (path: string): boolean => assetType(path) === 'text/html';

/** A file beside a page, in pieces; null when it may not have it, or it is not there. */
export async function readAsset(root: string, path: string): Promise<Asset | null> {
  const type = assetType(path);
  if (!type) return null;
  const pieces: string[] = [];
  let isTooLarge = false;
  try {
    await readPieces(projectFile(root, path, request), async (piece) => void pieces.push(piece), {
      onProgress: (_received, size) => {
        isTooLarge = size > MAX_BYTES;
      },
      cancelled: () => isTooLarge,
    });
    return { type, pieces };
  } catch {
    return null;
  }
}
