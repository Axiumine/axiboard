#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Turn the literal colours of the converted sheets (lib.mjs, SHEETS) into
// CSS custom properties, and write palette.css and the manifest
// (palette.generated.json, which theme-boot.js bundles). Idempotent:
// a sheet converted before is first given back its literals (palette.css),
// so a later fix written with a literal colour is picked up by running it again.
//
//   node scripts/css-vars/convert.mjs           write the sheets, palette.css and the manifest
//   node scripts/css-vars/convert.mjs --check   exit 1 if any of them is not what it would write

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { DESKTOP, LEGACY, MANIFEST, PALETTE_CSS, SHEETS, convertSheets, manifestJson, paletteCss, read, readPalette, substitute } from './lib.mjs';

const check = process.argv.includes('--check');
const palette = existsSync(PALETTE_CSS) ? readPalette(read(PALETTE_CSS)) : {};
const originals = Object.fromEntries(SHEETS.map((sheet) => [sheet, substitute(read(join(LEGACY, sheet)), palette)]));
const { converted, variables } = convertSheets(originals);

const outputs = [
  ...SHEETS.map((sheet) => [join(LEGACY, sheet), converted[sheet]]),
  [PALETTE_CSS, paletteCss(variables)],
  [MANIFEST, manifestJson(variables)],
];
let stale = 0;
for (const [path, text] of outputs) {
  if (existsSync(path) && read(path) === text) continue;
  if (check) {
    console.error(`out of date: ${relative(DESKTOP, path)}`);
    stale++;
  } else {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
    console.log(`css-vars → ${relative(DESKTOP, path)}`);
  }
}
if (check && stale) {
  console.error('Run node scripts/css-vars/convert.mjs and commit what it writes.');
  process.exit(1);
}
if (!check) console.log(`${Object.keys(variables).length} variables`);
