#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Prove a converted sheet is painted as before, under every app theme:
//   substitute(converted, palette)                        === original
//   substitute(converted, palette ∪ themeVariables(T))   === createRecolor(T).text(original)
// The original is the sheet at --base <sha> (git), else the converted sheet
// with palette.css put back (which only proves the second identity).
//
//   node scripts/css-vars/verify.mjs [--base <sha>]

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join, relative } from 'node:path';
import { AppThemes, DESKTOP, LEGACY, MANIFEST, PALETTE_CSS, SHEETS, read, readPalette, substitute } from './lib.mjs';

/**
 * Mismatches of every converted sheet under every theme ([] when all is well).
 * @param {{ base?: string | null }} [options]
 */
export function verify({ base = null } = {}) {
  const palette = readPalette(read(PALETTE_CSS));
  /** @type {{ variables: Record<string, import('./lib.mjs').SheetSlot> }} */
  const { variables } = JSON.parse(read(MANIFEST));
  const themes = [null, ...AppThemes.listAppThemes().map((t) => AppThemes.getAppTheme(t.id))];
  /** @type {string[]} */
  const problems = [];
  for (const sheet of SHEETS) {
    const path = join(LEGACY, sheet);
    const converted = read(path);
    const restored = substitute(converted, palette);
    let original = restored;
    if (base) {
      const rel = relative(DESKTOP, path);
      original = execFileSync('git', ['show', `${base}:${rel}`], { cwd: DESKTOP, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
      if (restored !== original) problems.push(`${sheet}: the palette does not give back the sheet at ${base}`);
    }
    if (/var\(--axc-/.test(restored)) problems.push(`${sheet}: a variable without a value in palette.css`);
    for (const theme of themes) {
      const lines = AppThemes.themeVariables(theme, variables).split('\n').filter(Boolean);
      const values = { ...palette };
      for (const line of lines) {
        const m = /^(--axc-[a-z0-9-]+): (.*);$/.exec(line);
        assert(m);
        values[m[1]] = m[2];
      }
      const painted = substitute(converted, values);
      if (painted !== AppThemes.createRecolor(theme).text(original)) problems.push(`${sheet}: ${theme ? theme.id : 'default'} paints it otherwise`);
    }
  }
  return problems;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const at = process.argv.indexOf('--base');
  const problems = verify({ base: at > 0 ? process.argv[at + 1] : null });
  const themes = AppThemes.listAppThemes().length;
  if (problems.length) {
    for (const p of problems) console.error(p);
    process.exit(1);
  }
  console.log(`${SHEETS.length} sheet(s) × ${themes} themes (+ default): 0 mismatches`);
}
