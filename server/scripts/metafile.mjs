// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is inside a bundle, kept for the licences of the server (third-party-notices.mjs), which stop on a bundle with none.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Keeps the metafile of a bundle as <dist>/licenses/meta/<name>.json.
 * @param {string} dist
 * @param {string} name
 * @param {{ metafile?: import('esbuild').Metafile }} result
 */
export function describe(dist, name, { metafile }) {
  const meta = path.join(dist, 'licenses', 'meta');
  mkdirSync(meta, { recursive: true });
  writeFileSync(path.join(meta, `${name}.json`), JSON.stringify(metafile));
}
