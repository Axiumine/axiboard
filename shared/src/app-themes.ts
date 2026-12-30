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
import { ON_LIGHT, HEX, clamp, parseColor, themeColor, toHex, toFunction, withAlpha, ratio, fromLab, toLch, fromLch, legible, contrastRatio, readableOn } from './app-themes-color';
import { DEFAULT_ACCENT, NEUTRAL_CHROMA, isLight, baseOf, neutral, accentOf } from './app-themes-base';
import { regionColorsOf, terminalPalette, editorPalette, codeRules } from './app-themes-palettes';
import type { AppThemeInfo, AppTheme, Recolor, RegionColors, Rgba, Base, FillInfo, Block, Slot, Use } from './app-themes-types';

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

const BORDER_PROPERTY = /^(?:border|outline|column-rule)(?:-|$)|-border(?:-color)?$/;
const kebab = (name: unknown): string =>
  String(name)
    .replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)
    .toLowerCase();
const isAccentLiteral = (c: Rgba): boolean => c.r === 128 && c.g === 136 && c.b === 255;

/** One colour of the app in the theme's terms. */
function mapColor(base: Base, accent: Rgba, c: Rgba, property: string): Rgba {
  const border = BORDER_PROPERTY.test(property);
  if (c.r === 0 && c.g === 0 && c.b === 0) {
    // Shadows and dimming: black stays, softer on light themes.
    return c.a < 1 && base.light ? withAlpha(c, c.a * 0.45) : c;
  }
  if (c.r === 255 && c.g === 255 && c.b === 255) {
    if (c.a >= 1) return base.strong;
    if (base.contrastBorder && border) return base.contrastBorder;
    return withAlpha(base.text, base.hc ? c.a * 2 : c.a);
  }
  if (isAccentLiteral(c)) return withAlpha(accent, c.a);
  let lch = toLch(c);
  if (lch.C < NEUTRAL_CHROMA) {
    if (base.contrastBorder && border && lch.L <= SURFACE_LIGHTNESS) return base.contrastBorder;
    return fromLab(neutral(base, lch.L), c.a);
  }
  if (lch.C >= ACCENT_MIN_CHROMA && lch.h >= ACCENT_HUES[0] && lch.h <= ACCENT_HUES[1]) {
    const to = toLch(accent);
    lch = { L: lch.L, C: lch.C * Math.min(1, to.C / APP_ACCENT_LCH.C), h: to.h };
  }
  if (lch.L < SURFACE_LIGHTNESS) {
    // A tinted surface: the lightness of the theme's step, the colour's own hue.
    const L = neutral(base, lch.L).L;
    return fromLch({ L, C: base.light || base.hc ? Math.min(lch.C, 0.06) : lch.C, h: lch.h }, c.a);
  }
  // Text, icons and fills: as they are where they read, darker or lighter where they would not.
  const wanted = base.hc ? 4.5 : clamp(ratio(withAlpha(c, 1), ON_LIGHT), 3, 4.5);
  return legible(fromLch(lch, c.a), base.backs, wanted, base.light);
}

const SKIPPED = /^(?:--.*font.*|(?:-webkit-)?mask|(?:-webkit-)?mask-image|font|font-family|content|src|animation|animation-name|transition|transition-property|will-change|grid|grid-area|grid-template|grid-template-areas|counter-reset|counter-increment|quotes)$/;
const STATES = /:(?:hover|focus-visible|focus-within|focus|active|disabled)\b/g;
const DECLARATION = /^((?:\s|\/\*[\s\S]*?\*\/)*)(--[\w-]+|-?[a-zA-Z][\w-]*)(\s*:)([\s\S]*)$/;

/** The index after the comment or string starting at i, or i when none starts there. */
function skipQuoted(text: string, i: number): number {
  const c = text[i];
  if (c === '/' && text[i + 1] === '*') {
    const end = text.indexOf('*/', i + 2);
    return end < 0 ? text.length : end + 2;
  }
  if (c !== '"' && c !== "'") return i;
  let j = i + 1;
  while (j < text.length && text[j] !== c && text[j] !== '\n') j += text[j] === '\\' ? 2 : 1;
  return Math.min(j + 1, text.length);
}

/** The index after the parenthesis closing the one at `open`. */
function closeParen(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const j = skipQuoted(text, i);
    if (j > i) {
      i = j - 1;
      continue;
    }
    if (text[i] === '(') depth++;
    else if (text[i] === ')' && --depth === 0) return i + 1;
  }
  return text.length;
}

/** The literal colours of a declaration's value, `offset` being where the value starts: each one's span and slot. */
function scanValue(value: string, offset: number, slotOf: (color: string) => Slot, uses: Use[]): void {
  let i = 0;
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- one class repeated, tried at one place only (sticky), with nothing after it to backtrack for
  const word = /[A-Za-z0-9_\\-]+/y;
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- a # and one class repeated, tried at one place only (sticky): nothing to backtrack for
  const hash = /#[0-9A-Za-z_-]+/y;
  const use = (from: number, to: number, color: string): void => {
    uses.push({ start: offset + from, end: offset + to, slot: slotOf(color) });
  };
  while (i < value.length) {
    const quoted = skipQuoted(value, i);
    if (quoted > i) {
      i = quoted;
      continue;
    }
    hash.lastIndex = i;
    const h = hash.exec(value);
    if (h) {
      if (HEX.test(h[0])) use(i, hash.lastIndex, h[0]);
      i = hash.lastIndex;
      continue;
    }
    word.lastIndex = i;
    const w = word.exec(value);
    if (!w) {
      i++;
      continue;
    }
    const name = w[0].toLowerCase();
    let end = word.lastIndex;
    if (value[end] === '(') {
      if (name === 'url') {
        end = closeParen(value, end);
      } else if (name === 'var') {
        // The reference stays; a literal colour it falls back on is the app's.
        end = closeParen(value, end);
        const call = value.slice(i, end);
        const comma = call.indexOf(',');
        if (comma >= 0) scanValue(call.slice(comma + 1), offset + i + comma + 1, slotOf, uses);
      } else if (/^(?:rgba?|hsla?)$/.test(name)) {
        // Relative colours and calculated ones are left as they are.
        end = closeParen(value, end);
        const call = value.slice(i, end);
        if (parseColor(call)) use(i, end, call);
      } // color-mix(), gradients …: their arguments are read on
    } else if (name === 'white' || name === 'black') use(i, end, w[0]);
    i = end;
  }
}

const IMPORTANT = /\s*!\s*important\s*$/i;

/** What a rule fills its box with: 'paper' (literal white), the accent, a solid colour (as written), or nothing to read text on. */
function fillOf(value: string): FillInfo | null {
  const text = value.replace(IMPORTANT, '').trim();
  if (/^var\(\s*--accent\s*(?:,[^()]*)?\)$/.test(text)) return { accent: true };
  const mixed = /^color-mix\([^,]+,\s*var\(\s*--accent\s*\)\s+([\d.]+)%\s*,\s*([^()]*)\)$/.exec(text);
  if (mixed) {
    const [, share, rest = ''] = mixed;
    return Number(share) >= 60 && !/transparent/.test(rest) ? { accent: true } : null;
  }
  const c = parseColor(text);
  if (!c || c.a < 0.85) return null;
  if (c.r === 255 && c.g === 255 && c.b === 255 && c.a === 1) return { paper: true };
  if (isAccentLiteral(c)) return { accent: true };
  return toLch(c).C >= 0.08 ? { color: text } : null;
}

/** A scan under way: the sheet, the colours found, the rules open and the fill of each rule seen. */
interface Scan {
  css: string;
  uses: Use[];
  fills: Map<string, FillInfo | null>;
  stack: Block[];
}

/** Adds the declaration css.slice(start, end) holds, if it is one, to the open rule. */
function declare({ css, stack }: Scan, start: number, end: number): void {
  const m = DECLARATION.exec(css.slice(start, end));
  if (!m) return;
  const [, lead = '', property = '', colon = '', value = ''] = m;
  const valueStart = start + lead.length + property.length + colon.length;
  // The open rule is the last one of the stack.
  for (const open of stack.slice(-1)) open.declarations.push({ property: property.toLowerCase(), value, start: valueStart, end });
}

/** Gives the slots of a rule that closed. */
function finish({ css, uses, fills }: Scan, { selector, declarations }: Block): void {
  const selectors = selector
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(',')
    .map((s) => s.trim().replace(/\s+/g, ' '));
  const background = declarations.filter((d) => d.property === 'background' || d.property === 'background-color').pop();
  let fill: FillInfo | null | undefined = null;
  if (background) {
    fill = fillOf(background.value);
    for (const s of selectors) if (s && s.search(STATES) < 0) fills.set(s, fill);
  } else if (selector) {
    const inherited = selectors.map((s) => (s.search(STATES) < 0 ? null : fills.get(s.replace(STATES, ''))));
    if (inherited.every((f) => f && !f.paper)) fill = inherited[0];
  }
  for (const { property, value, start, end } of declarations) {
    if (SKIPPED.test(property)) continue;
    const isText = property === 'color' || property === '-webkit-text-fill-color';
    if (fill && fill.paper && (isText || property === 'background' || property === 'background-color')) continue;
    if (property === 'color-scheme') {
      // The browser's own controls and scroll bars.
      const dark = /^(\s*)(dark)\b/i.exec(value);
      if (dark) {
        const [found, space = '', word = ''] = dark;
        uses.push({ start: start + space.length, end: start + found.length, slot: { kind: 'scheme', text: word } });
      }
    } else if (property === '--accent') {
      const important = IMPORTANT.exec(value);
      const from = start + value.length - value.trimStart().length;
      const to = important ? end - important[0].length : end;
      uses.push({ start: from, end: Math.max(from, to), slot: { kind: 'accentDecl', text: css.slice(from, Math.max(from, to)) } });
    } else {
      const color = isText && fill ? parseColor(value.replace(IMPORTANT, '')) : null;
      if (fill && color && color.a > 0 && toLch(color).C < NEUTRAL_CHROMA) {
        // Grey, white or black text on a solid fill: whatever reads on the fill as it is now.
        const on: { accent: true } | { color: string } = fill.color ? { color: fill.color } : { accent: true };
        scanValue(value, start, (text) => ({ kind: 'onFill', text, alpha: color.a, fill: on }), uses);
      } else {
        const border = BORDER_PROPERTY.test(kebab(property));
        scanValue(value, start, (text) => (border ? { kind: 'border', text } : { kind: 'plain', text }), uses);
      }
    }
  }
}

/**
 * The colours a theme paints in a style sheet, a list of declarations or a
 * single value, in the order of the source. The same for every theme: paper
 * fills (literal white) and the properties a theme never paints (fonts,
 * content, animations …) have none.
 */
function scanColors(css: string): Use[] {
  const uses: Use[] = [];
  const plain = (color: string): Slot => ({ kind: 'plain', text: color });
  const fills = new Map<string, FillInfo | null>(); // selector → the fill of its rule, for its :hover and the like
  const block = (selector: string): Block => ({ selector, declarations: [] });
  const root = block('');
  const stack: Block[] = [root];
  const scan: Scan = { css, uses, fills, stack };
  const close = (closed: Block): void => finish(scan, closed);

  if (!/[{};:]/.test(css)) {
    scanValue(css, 0, plain, uses);
    return uses;
  }
  let start = 0;
  let depth = 0;
  for (let i = 0; i < css.length; i++) {
    const quoted = skipQuoted(css, i);
    if (quoted > i) {
      i = quoted - 1;
      continue;
    }
    const c = css[i];
    if (c === '(') depth++;
    else if (c === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0 && (c === '{' || c === ';' || c === '}')) {
      if (c === '{') stack.push(block(css.slice(start, i)));
      else {
        declare(scan, start, i);
        if (c === '}' && stack.length > 1) stack.splice(-1).forEach(close);
      }
      start = i + 1;
    }
  }
  // A value on its own ("0 0 4px rgba(0,0,0,.4)") has no property.
  if (stack.length === 1 && !root.declarations.length && start === 0 && !DECLARATION.test(css)) {
    scanValue(css, 0, plain, uses);
    return uses;
  }
  declare(scan, start, css.length);
  while (stack.length) stack.splice(-1).forEach(close);
  return uses.sort((a, b) => a.start - b.start);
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
      const parsed = parseColor(value);
      if (!parsed || parsed.a === 0) out = value;
      else {
        const next = mapColor(base, accent, parsed, name);
        const same = next.r === parsed.r && next.g === parsed.g && next.b === parsed.b && next.a === parsed.a;
        // A hex colour stays one (code may append to it), a function stays a function.
        // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored at the start, and its run of spaces cannot match the letters after it
        out = same ? value : /^\s*(?:rgb|hsl)/i.test(value) ? toFunction(next) : toHex(next);
      }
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
