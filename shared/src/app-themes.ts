// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// app-themes.js — the app themes (Settings > Application > Theme): the whole
// app, on the computer and on the phone, follows a Visual Studio Code theme.
//
// The default theme, 'axiboard', is the app's own look and has no theme
// object: getAppTheme() gives null for it, createRecolor(null) changes nothing,
// and the palettes below are null, so each app keeps what it has.
//
// For a theme there are two ways to paint, used together:
//  - createRecolor(theme) maps the app's dark palette (public/*.css, the
//    phone's theme.ts and styles) onto the theme, colour by colour: neutrals
//    follow the lightness steps from the theme's background to its text, so
//    surfaces keep their order and light themes invert; status colours keep
//    their hue and stay readable; white overlays become overlays of the text
//    colour; black shadows stay, softer on light themes; high contrast themes
//    get solid borders.
//  - regionColors(theme) gives the regions VS Code paints on their own (side
//    bar, title bar, tabs, status bar …), terminalPalette(theme) the terminal
//    and editorPalette(theme) the editors and highlighted code.
//
// The themes are in app-theme-data.js, which must be loaded first in a classic
// script. Shared with the phone app (@axiboard/shared): no DOM, no Node.
import * as DATA from './app-theme-data';
import { ON_LIGHT, clamp, parseColor, themeColor, toHex, toFunction, withAlpha, ratio, fromLab, toLch, fromLch, legible, contrastRatio, readableOn } from './app-themes-color';
import { DEFAULT_ACCENT, NEUTRAL_CHROMA, isLight, baseOf, neutral, accentOf } from './app-themes-base';
import { regionColorsOf, terminalPalette, editorPalette, codeRules } from './app-themes-palettes';
import { BORDER_PROPERTY, kebab, isPure, isAccentLiteral, scanColors } from './app-themes-scan';
import type { AppThemeInfo, AppTheme, Recolor, RegionColors, Rgba, Base, Lch, Slot } from './app-themes-types';

export type { AppThemeType, AppThemeInfo, SyntaxKind, AppTheme, Recolor, Region, RegionColors, TerminalPalette, CodeTokenStyle, CodeRule, EditorPalette, Slot, Use } from './app-themes-types';

const DEFAULT_THEME_ID = 'axiboard';
const DEFAULT_THEME_NAME = 'Axiboard (default)';
// The colours of the app's palette the mapping is anchored to.
const APP_ACCENT_LCH = { C: 0.173, h: 278 };
// Literal shades of the default accent: these hues, saturated enough to be no grey.
const ACCENT_HUES: readonly [number, number] = [274, 283];
const ACCENT_MIN_CHROMA = 0.06;
// Chromatic colours darker than this are tinted surfaces, lighter ones are text, icons and fills.
const SURFACE_LIGHTNESS = 0.5;

const byId = new Map<string, AppTheme>();
for (const theme of DATA.THEMES) {
  Object.freeze(theme.colors);
  Object.freeze(theme.syntax);
  Object.freeze(theme.ansi);
  byId.set(theme.id, Object.freeze(theme));
}

/** The themes there are, built-in ones first, without the default one. */
function listAppThemes(): AppThemeInfo[] {
  return DATA.THEMES.map(({ id, name, category, type }) => ({ id, name, category, type }));
}

/** A theme by its id; null for the default theme and for an unknown id. */
function getAppTheme(id: unknown): AppTheme | null {
  return byId.get(String(id)) || null;
}

// ── Recolouring ────────────────────────────────────────────────────

/** Black, the app's shadows and dimming: it stays, softer on light themes. */
function shadowColor(base: Base, c: Rgba): Rgba {
  return c.a < 1 && base.light ? withAlpha(c, c.a * 0.45) : c;
}

/** White: the theme's strong text when solid; else an overlay of its text colour, a solid border in high contrast. */
function overlayColor(base: Base, c: Rgba, border: boolean): Rgba {
  if (c.a >= 1) return base.strong;
  if (base.contrastBorder && border) return base.contrastBorder;
  return withAlpha(base.text, base.hc ? c.a * 2 : c.a);
}

/** A grey: the theme's step of the same lightness. */
function greyColor(base: Base, c: Rgba, L: number, border: boolean): Rgba {
  if (base.contrastBorder && border && L <= SURFACE_LIGHTNESS) return base.contrastBorder;
  return fromLab(neutral(base, L), c.a);
}

/** A shade of the app's default accent takes the hue of the theme's; any other colour keeps its own. */
function inAccentHue(lch: Lch, accent: Rgba): Lch {
  if (!(lch.C >= ACCENT_MIN_CHROMA && lch.h >= ACCENT_HUES[0] && lch.h <= ACCENT_HUES[1])) return lch;
  const to = toLch(accent);
  return { L: lch.L, C: lch.C * Math.min(1, to.C / APP_ACCENT_LCH.C), h: to.h };
}

/** A colour that is no grey, `lch` being what it is to become. */
function chromaticColor(base: Base, c: Rgba, lch: Lch): Rgba {
  if (lch.L < SURFACE_LIGHTNESS) {
    // A tinted surface: the lightness of the theme's step, the colour's own hue.
    const L = neutral(base, lch.L).L;
    return fromLch({ L, C: base.light || base.hc ? Math.min(lch.C, 0.06) : lch.C, h: lch.h }, c.a);
  }
  // Text, icons and fills: as they are where they read, darker or lighter where they would not.
  const wanted = base.hc ? 4.5 : clamp(ratio(withAlpha(c, 1), ON_LIGHT), 3, 4.5);
  return legible(fromLch(lch, c.a), base.backs, wanted, base.light);
}

/** One colour of the app in the theme's terms. */
function mapColor(base: Base, accent: Rgba, c: Rgba, property: string): Rgba {
  const border = BORDER_PROPERTY.test(property);
  if (isPure(c, 0)) return shadowColor(base, c);
  if (isPure(c, 255)) return overlayColor(base, c, border);
  if (isAccentLiteral(c)) return withAlpha(accent, c.a);
  const lch = toLch(c);
  if (lch.C < NEUTRAL_CHROMA) return greyColor(base, c, lch.L, border);
  return chromaticColor(base, c, inAccentHue(lch, accent));
}

const sameColor = (a: Rgba, b: Rgba): boolean => a.r === b.r && a.g === b.g && a.b === b.b && a.a === b.a;

/** A literal colour in the theme's terms, written as it was: what is no colour, or does not change, stays as it is. */
function recolored(base: Base, accent: Rgba, value: string, property: string): string {
  const parsed = parseColor(value);
  if (!parsed || parsed.a === 0) return value;
  const next = mapColor(base, accent, parsed, property);
  if (sameColor(next, parsed)) return value;
  // A hex colour stays one (code may append to it), a function stays a function.
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored at the start, and its run of spaces cannot match the letters after it
  return /^\s*(?:rgb|hsl)/i.test(value) ? toFunction(next) : toHex(next);
}

/** What a theme's recolor needs beside its colour mapping. */
interface Painter {
  recolor: Recolor;
  accent: Rgba;
  bg: string;
  light: boolean;
}
const painters = new WeakMap<Recolor, Painter>();

/** What `painter` puts in a slot. */
function paintSlot(slot: Slot, { recolor, accent, bg, light }: Painter): string {
  switch (slot.kind) {
    case 'plain':
      return recolor.color(slot.text);
    case 'border':
      return recolor.color(slot.text, 'border');
    case 'onFill': {
      const under = 'accent' in slot.fill ? toHex(accent) : recolor.color(slot.fill.color, 'background-color');
      return toHex(withAlpha(themeColor(readableOn(under, bg)), slot.alpha));
    }
    case 'accentDecl':
      return toHex(accent);
    case 'scheme':
      return light ? 'light' : slot.text;
  }
}

/** What a theme (null: the default one, which changes nothing) puts in a slot. */
function slotColor(theme: AppTheme | null, slot: Slot): string {
  const painter = theme ? painters.get(createRecolor(theme)) : undefined;
  return painter ? paintSlot(slot, painter) : slot.text;
}

/**
 * A theme's values of CSS custom properties standing for slots, as
 * declarations for :root (`--name: value;`, one per line, in the manifest's order).
 */
function themeVariables(theme: AppTheme | null, manifest: Readonly<Record<string, Slot>>): string {
  return Object.entries(manifest)
    .map(([name, slot]) => `${name}: ${slotColor(theme, slot)};`)
    .join('\n');
}

/** A style sheet, a list of declarations or a single value, recoloured. */
function paintCss(css: string, painter: Painter): string {
  let out = '';
  let done = 0;
  for (const { start, end, slot } of scanColors(css)) {
    out += css.slice(done, start) + paintSlot(slot, painter);
    done = end;
  }
  return out + css.slice(done);
}

const IDENTITY: Recolor = Object.freeze({ color: <T>(value: T): T => value, text: <T>(value: T): T => value });
const recolors = new Map<string, Recolor>(); // id → its recolor, whose answers are kept
// Each recolor keeps whole style sheets: browsing the themes must not keep
// those of every theme passed.
const KEPT_RECOLORS = 8;

/** The recolor kept for a theme, which is then the most recently used one. */
function keptRecolor(key: string): Recolor | undefined {
  const kept = recolors.get(key);
  if (kept) {
    // The most recently used last: the first is the one to forget.
    recolors.delete(key);
    recolors.set(key, kept);
  }
  return kept;
}

/**
 * How the app's colours become the theme's: { color(cssColor, property?),
 * text(cssText) }, with the theme's accent. The default theme (null) changes
 * nothing.
 */
function createRecolor(theme: AppTheme | null): Recolor {
  if (!theme) return IDENTITY;
  const key = theme.id;
  const kept = keptRecolor(key);
  if (kept) return kept;
  const base = baseOf(theme);
  const accent = themeColor(accentOf(theme));
  const colors = new Map<string, unknown>();
  const texts = new Map<string, string>();
  /** One literal colour; anything else (var(), currentColor, a relative colour) comes back as it is. */
  function color<T>(value: T, property?: string): T;
  function color(value: unknown, property?: string): unknown {
    if (typeof value !== 'string') return value;
    const name = property ? kebab(property) : '';
    // Only borders are mapped differently, so only they are kept apart.
    const slot = BORDER_PROPERTY.test(name) ? `border ${value}` : value;
    let out = colors.get(slot);
    if (out === undefined) {
      out = recolored(base, accent, value, name);
      colors.set(slot, out);
    }
    return out;
  }
  /** A style sheet, a list of declarations or a value. Selectors, url()s, strings and font names are not touched. */
  function text<T>(css: T): T;
  function text(css: unknown): unknown {
    if (typeof css !== 'string') return css;
    let out = texts.get(css);
    if (out === undefined) {
      out = paintCss(css, painter);
      texts.set(css, out);
    }
    return out;
  }
  const painter: Painter = { recolor: Object.freeze({ color, text }), accent, bg: toHex(base.bg), light: base.light };
  painters.set(painter.recolor, painter);
  recolors.set(key, painter.recolor);
  for (const oldest of [...recolors.keys()].slice(0, -KEPT_RECOLORS)) recolors.delete(oldest);
  return painter.recolor;
}

/** The colours of the regions VS Code paints on their own (regionColorsOf); null for the default theme. */
function regionColors(theme: AppTheme): RegionColors;
function regionColors(theme: AppTheme | null): RegionColors | null;
function regionColors(theme: AppTheme | null): RegionColors | null {
  return theme ? regionColorsOf(theme, createRecolor(theme)) : null;
}

/** The Lezer tags a rule of editorPalette names, from @lezer/highlight's `tags`. */
function lezerTags<Tag>(names: readonly string[], tags: Readonly<Record<string, unknown>>): Tag[];
function lezerTags(names: readonly string[], tags: Readonly<Record<string, unknown>>): unknown[] {
  return names.map(function tag(name: string): unknown {
    const call = /^(\w+)\((.+)\)$/.exec(name);
    const found = tags[call?.[1] ?? name];
    if (!call) return found;
    if (typeof found !== 'function') throw new TypeError(`Not a modifier of tags: ${name}`);
    // The one argument of the modifier: the second group of the match.
    return found.call(tags, tag(call.slice(2).join('')));
  });
}

const LICENSE_NOTICES = DATA.LICENSE_NOTICES;

export { DEFAULT_THEME_ID, DEFAULT_THEME_NAME, DEFAULT_ACCENT, LICENSE_NOTICES, listAppThemes, getAppTheme, isLight, accentOf, createRecolor, regionColors, terminalPalette, editorPalette, codeRules, lezerTags, readableOn, contrastRatio, parseColor, scanColors, slotColor, themeVariables };
