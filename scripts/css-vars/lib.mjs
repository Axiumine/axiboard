// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The app's colours as CSS custom properties: what convert.mjs and verify.mjs
// share. A converted sheet says var(--axc-…) where it had a literal colour;
// palette.css gives each variable that literal, exactly as it was written, and
// a theme gives it its own value (themeVariables in app-themes): the slot of
// the colour (plain, border, on a fill, the accent, the colour scheme) says
// how, the same way createRecolor paints the literal.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DESKTOP = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const LEGACY = join(DESKTOP, 'src', 'renderer', 'legacy');
export const PALETTE_CSS = join(LEGACY, 'palette.css');
export const MANIFEST = join(DESKTOP, 'src', 'renderer', 'theme', 'palette.generated.json');
// The sheets whose colours are variables: every sheet of the pages but the
// themes' own rules and the fonts' (OWN_SHEETS), which have none to convert.
export const OWN_SHEETS = ['app-theme.css', 'app-font.css'];
export const SHEETS = [
  'style.css',
  'git-graph.css',
  'pull-requests.css',
  'actions.css',
  'factory.css',
  'activity.css',
  'workboard.css',
  'workboard-board.css',
  'workboard-data.css',
  'web-page.css',
  'command-catalog.css',
  'session-overview.css',
  'session-overview-panel.css',
  'session-overview-closed.css',
  'overview.css',
  'tiles.css',
  'stopped-session.css',
  'sessions-tab.css',
  'sidebar-nav.css',
  'session-map.css',
  'pptx-preview.css',
  'document-pdf.css',
  'document-word.css',
  'voice.css',
  'voice-board.css',
  'chat.css',
  'genui.css',
  'genui-dialog.css',
  'annotations.css',
  'listening.css',
  'screen-control.css',
  'agent-profiles.css',
];

// What is used of the app themes' engine (shared/src/app-themes.ts), said here: an import of its types would put
// that module in the type check of the scripts.
/**
 * A colour of a sheet, as scanColors gives it.
 * @typedef {{ kind: 'plain' | 'border' | 'accentDecl' | 'scheme', text: string } | { kind: 'onFill', text: string, fill: { accent: true } | { color: string } }} SheetSlot
 */
/** @typedef {{ id: string }} Theme */
/**
 * @typedef {object} ThemeEngine
 * @property {(input: string) => { r: number, g: number, b: number, a: number } | null} parseColor
 * @property {(css: string) => { start: number, end: number, slot: SheetSlot }[]} scanColors
 * @property {() => Theme[]} listAppThemes
 * @property {(id: string) => Theme | null} getAppTheme
 * @property {(theme: Theme | null, variables: Record<string, SheetSlot>) => string} themeVariables
 * @property {(theme: Theme | null) => { text: (css: string) => string }} createRecolor
 */

const require = createRequire(import.meta.url);
/** The app themes' engine (the same code the pages import from shared). */
// The palette data: the classic copy testing/build-classic.mjs makes from shared/src/app-themes.ts.
/** @type {ThemeEngine} */
export const AppThemes = require(join(DESKTOP, 'testing', 'classic', 'app-themes.js'));

const VAR = /var\((--axc-[a-z0-9-]+)\)/g;

/**
 * `text` with each var(--axc-…) of `values` replaced by its value.
 * @param {string} text
 * @param {Record<string, string>} values
 */
export function substitute(text, values) {
  return text.replace(VAR, (/** @type {string} */ whole, /** @type {string} */ name) => (Object.hasOwn(values, name) ? values[name] : whole));
}

/**
 * A slot's colour as hex digits (rrggbb, or rrggbbaa when not opaque), for a variable's name.
 * @param {string} text
 */
function hexOf(text) {
  // Every colour of a slot can be read: AppThemes.scanColors gives no other.
  const c = AppThemes.parseColor(text);
  assert(c);
  const two = (/** @type {number} */ n) => Math.round(n).toString(16).padStart(2, '0');
  const alpha = c.a >= 1 ? '' : two(c.a * 255);
  return `${two(c.r)}${two(c.g)}${two(c.b)}${alpha}`;
}

/**
 * The name a slot's variable gets before any suffix.
 * @param {SheetSlot} slot
 */
function baseName(slot) {
  switch (slot.kind) {
    case 'plain':
      return `--axc-plain-${hexOf(slot.text)}`;
    case 'border':
      return `--axc-border-${hexOf(slot.text)}`;
    case 'onFill':
      return `--axc-onfill-${hexOf(slot.text)}-on-${'accent' in slot.fill ? 'accent' : hexOf(slot.fill.color)}`;
    case 'accentDecl':
      return '--axc-accent';
    default:
      return `--axc-scheme-${slot.text.toLowerCase()}`; // 'scheme', the last kind AppThemes.scanColors gives
  }
}

/**
 * The sheets converted: `originals` (name → text as written) become var()s.
 * Each distinct slot gets one variable, named by its kind and colour, with a
 * suffix for another spelling of the same colour (#fff and #ffffff).
 * @param {Record<string, string>} originals
 */
export function convertSheets(originals) {
  /** @type {Map<string, string>} */
  const bySlot = new Map(); // JSON of the slot → name
  /** @type {Record<string, SheetSlot>} */
  const variables = {}; // name → slot
  /** @type {Set<string>} */
  const taken = new Set();
  /** @type {Record<string, string>} */
  const converted = {};
  for (const [sheet, css] of Object.entries(originals)) {
    let out = '';
    let done = 0;
    for (const { start, end, slot } of AppThemes.scanColors(css)) {
      const key = JSON.stringify(slot);
      let name = bySlot.get(key);
      if (!name) {
        const base = baseName(slot);
        name = base;
        let spelling = 1;
        while (taken.has(name)) name = `${base}-${++spelling}`;
        taken.add(name);
        bySlot.set(key, name);
        variables[name] = slot;
      }
      out += css.slice(done, start) + `var(${name})`;
      done = end;
    }
    converted[sheet] = out + css.slice(done);
  }
  return { converted, variables };
}

/**
 * palette.css: each variable with its literal, as written in the sheets.
 * @param {Record<string, SheetSlot>} variables
 */
export function paletteCss(variables) {
  const lines = Object.entries(variables).map(([name, slot]) => `  ${name}: ${slot.text};`);
  return `/* Generated by scripts/css-vars/convert.mjs from ${SHEETS.join(', ')}. Do not edit: change the sheets, then run it.
   The app's colours as written in the converted sheets; an app theme gives them its own (theme-boot.js). */
:root {
${lines.join('\n')}
}
`;
}

/**
 * The manifest: which sheets are converted, and each variable's slot.
 * @param {Record<string, SheetSlot>} variables
 */
export function manifestJson(variables) {
  return JSON.stringify({ sheets: SHEETS, variables }, null, 1) + '\n';
}

/**
 * The literal of each variable, read back from palette.css.
 * @param {string} text
 */
export function readPalette(text) {
  /** @type {Record<string, string>} */
  const out = {};
  // Blank lines before a variable are not read again, and the space before its value ends where the value starts: linear.
  for (const m of text.matchAll(/^[\t ]*(--axc-[a-z0-9-]+):\s*(;|\S.*;)$/gm)) out[m[1]] = m[2].slice(0, -1);
  return out;
}

export const read = (/** @type {string} */ path) => readFileSync(path, 'utf8');
