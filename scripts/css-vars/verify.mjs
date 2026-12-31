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

/** @typedef {import('./lib.mjs').Theme | null} AppTheme */
/**
 * What every sheet is checked against.
 * @typedef {{ palette: Record<string, string>, variables: Record<string, import('./lib.mjs').SheetSlot>, themes: AppTheme[], base: string | null }} Check
 */

/**
 * A sheet as it was at `base`, with a problem noted when the palette does not give it back.
 * @param {string} base
 * @param {string} sheet
 * @param {string} restored
 * @param {string[]} problems
 */
function originalAt(base, sheet, restored, problems) {
  const rel = relative(DESKTOP, join(LEGACY, sheet));
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- the developer's own git
  const original = execFileSync('git', ['show', `${base}:${rel}`], { cwd: DESKTOP, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (restored !== original) problems.push(`${sheet}: the palette does not give back the sheet at ${base}`);
  return original;
}

/**
 * The value of each variable under a theme: the palette's, or the theme's own.
 * @param {AppTheme} theme
 * @param {Check} check
 */
function valuesUnder(theme, { palette, variables }) {
  const lines = AppThemes.themeVariables(theme, variables).split('\n').filter(Boolean);
  const values = { ...palette };
  for (const line of lines) {
    const m = /^(--axc-[a-z0-9-]+): (.*);$/.exec(line);
    assert(m);
    values[m[1]] = m[2];
  }
  return values;
}

/**
 * The mismatches of one converted sheet.
 * @param {string} sheet
 * @param {Check} check
 */
function sheetProblems(sheet, check) {
  /** @type {string[]} */
  const problems = [];
  const converted = read(join(LEGACY, sheet));
  const restored = substitute(converted, check.palette);
  const original = check.base ? originalAt(check.base, sheet, restored, problems) : restored;
  if (/var\(--axc-/.test(restored)) problems.push(`${sheet}: a variable without a value in palette.css`);
  for (const theme of check.themes) {
    const painted = substitute(converted, valuesUnder(theme, check));
    if (painted !== AppThemes.createRecolor(theme).text(original)) problems.push(`${sheet}: ${theme ? theme.id : 'default'} paints it otherwise`);
  }
  return problems;
}

/**
 * Mismatches of every converted sheet under every theme ([] when all is well).
 * @param {{ base?: string | null }} [options]
 */
export function verify({ base = null } = {}) {
  const palette = readPalette(read(PALETTE_CSS));
  /** @type {{ variables: Record<string, import('./lib.mjs').SheetSlot> }} */
  const { variables } = JSON.parse(read(MANIFEST));
  const themes = [null, ...AppThemes.listAppThemes().map((t) => AppThemes.getAppTheme(t.id))];
  return SHEETS.flatMap((sheet) => sheetProblems(sheet, { palette, variables, themes, base }));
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
