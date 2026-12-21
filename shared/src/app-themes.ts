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

type AppThemeType = 'dark' | 'light' | 'hcDark' | 'hcLight';

interface AppThemeInfo {
  id: string;
  name: string;
  category: 'builtin' | 'community';
  type: AppThemeType;
}

type SyntaxKind =
  | 'comment' | 'keyword' | 'control' | 'string' | 'number' | 'constant' | 'function'
  | 'variable' | 'type' | 'operator' | 'tag' | 'attribute' | 'regex' | 'invalid';

interface AppTheme extends AppThemeInfo {
  /** The theme's VS Code colours, by their keys ('editor.background' …). */
  readonly colors: Readonly<DATA.ThemeData['colors']>;
  readonly syntax: Readonly<Record<SyntaxKind, string>>;
  /** The 16 ANSI terminal colours: black … white, then the bright ones. */
  readonly ansi: Readonly<DATA.ThemeData['ansi']>;
}

interface Recolor {
  /**
   * One literal colour of the app in the theme's terms. `property` (CSS or React
   * Native name, e.g. 'borderColor') lets high contrast themes give borders
   * their own colour. var(), currentColor, transparent and relative colours come
   * back as they are. A hex colour comes back as hex, a function as a function.
   */
  color<T>(value: T, property?: string): T;
  /**
   * A style sheet, a list of declarations or a single value, recoloured: only
   * the colours in its values (also those var() falls back on), `--accent`, and
   * `color-scheme: dark` on light themes.
   */
  text<T>(css: T): T;
}

interface Region { background: string; foreground: string; border: string }

interface RegionColors {
  light: boolean;
  highContrast: boolean;
  /** The main area (the editor's background in VS Code). */
  background: string;
  foreground: string;
  mutedForeground: string;
  accent: string;
  border: string;
  focus: string;
  sidebar: Region;
  activityBar: Region & { inactiveForeground: string };
  titlebar: Region;
  tabs: {
    bar: string;
    activeBackground: string;
    activeForeground: string;
    inactiveBackground: string;
    inactiveForeground: string;
    border: string;
    activeBorder: string;
  };
  statusBar: Region;
  panel: Region;
  widget: Region;
  input: Region & { placeholder: string };
  /** `border` is 'transparent' when the theme draws none. */
  button: Region & { hoverBackground: string };
  badge: { background: string; foreground: string };
  selection: { background: string; foreground: string };
  hover: { background: string };
}

/** The theme of an xterm.js terminal. */
interface TerminalPalette {
  background: string;
  foreground: string;
  cursor: string;
  cursorAccent: string;
  selectionBackground: string;
  /** High contrast themes only. */
  selectionForeground?: string;
  selectionInactiveBackground: string;
  black: string;
  red: string;
  green: string;
  yellow: string;
  blue: string;
  magenta: string;
  cyan: string;
  white: string;
  brightBlack: string;
  brightRed: string;
  brightGreen: string;
  brightYellow: string;
  brightBlue: string;
  brightMagenta: string;
  brightCyan: string;
  brightWhite: string;
}

interface CodeTokenStyle {
  color?: string;
  fontStyle?: 'italic';
  fontWeight?: 'bold';
  textDecoration?: 'underline' | 'line-through';
}

interface CodeRule {
  /** Lezer tags by name, 'name' or 'modifier(name)': see lezerTags. */
  tags: string[];
  style: CodeTokenStyle;
}

interface EditorPalette {
  dark: boolean;
  background: string;
  /** Also the colour of code no rule colours. */
  foreground: string;
  cursor: string;
  selection: string;
  selectionInactive: string;
  selectionMatch: string;
  /** Translucent: it is drawn over the selection. */
  lineHighlight: string;
  gutterBackground: string;
  lineNumber: string;
  lineNumberActive: string;
  indentGuide: string;
  matchingBracket: string;
  searchMatch: string;
  searchMatchSelected: string;
  /** The line a search result or a link points at. */
  markedLine: string;
  accent: string;
  border: string;
  widget: Region;
  tokens: Record<SyntaxKind, CodeTokenStyle>;
  /** In order, for CodeMirror's HighlightStyle.define or Lezer's tagHighlighter. */
  rules: CodeRule[];
}

// Internal shapes of the colour maths and of the mapping.
interface Rgba { r: number; g: number; b: number; a: number }
interface Lab { L: number; A: number; B: number }
interface Lch { L: number; C: number; h: number }
interface Base {
  light: boolean;
  hc: boolean;
  bg: Rgba;
  fg: Rgba;
  end: Rgba;
  surface1: Rgba;
  surface2: Rgba;
  backs: Rgba[];
  text: Rgba;
  strong: Rgba;
  contrastBorder: Rgba | null;
  anchors: [number, Lab][];
}
interface FillInfo { accent?: true; paper?: true; color?: string }
interface Decl { property: string; value: string; start: number; end: number }
interface Block { selector: string; declarations: Decl[] }
type CodeKind = SyntaxKind | 'foreground' | null;

const DEFAULT_THEME_ID = 'axiboard';
const DEFAULT_THEME_NAME = 'Axiboard (default)';
// The default accent (accent.js), and the colours of the app's palette the mapping is anchored to.
const DEFAULT_ACCENT = '#8088ff';
const APP_BACKGROUND = '#111118';
const APP_ACCENT_LCH = { C: 0.173, h: 278 };
// Literal shades of the default accent: these hues, saturated enough to be no grey.
const ACCENT_HUES = [274, 283];
const ACCENT_MIN_CHROMA = 0.06;
// Below this chroma a colour is one of the app's tinted greys.
const NEUTRAL_CHROMA = 0.05;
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

/** Whether a theme is a light one. The default theme (null) is dark. */
function isLight(theme: AppTheme | null): boolean {
  return !!theme && (theme.type === 'light' || theme.type === 'hcLight');
}

const isHighContrast = (theme: AppTheme): boolean => theme.type === 'hcDark' || theme.type === 'hcLight';

// ── Colours ────────────────────────────────────────────────────────

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const byte = (v: number): number => clamp(Math.round(v), 0, 255);
const rgba = (r: number, g: number, b: number, a: number = 1): Rgba => ({ r, g, b, a });
const WHITE = rgba(255, 255, 255);
const BLACK = rgba(0, 0, 0);

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;

/** A number or a percentage of `whole`; NaN for anything else. */
function part(text: string, whole: number): number {
  const percent = text.endsWith('%');
  const digits = percent ? text.slice(0, -1) : text;
  if (!NUMBER.test(digits)) return NaN;
  return percent ? (Number(digits) / 100) * whole : Number(digits);
}

function hue(text: string): number {
  const digits = text.replace(/(?:deg|grad|rad|turn)$/i, '');
  if (!NUMBER.test(digits)) return NaN;
  const degrees = Number(digits) * (({ deg: 1, grad: 0.9, rad: 180 / Math.PI, turn: 360 }) as Record<string, number>)[text.slice(digits.length).toLowerCase() || 'deg'];
  return ((degrees % 360) + 360) % 360;
}

function fromHsl(h: number, s: number, l: number, a: number): Rgba {
  const k = (n: number): number => (n + h / 30) % 12;
  const f = (n: number): number => l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return rgba(byte(f(0) * 255), byte(f(8) * 255), byte(f(4) * 255), a);
}

/** { r, g, b, a } of a literal CSS colour (hex, rgb(), hsl(), white, black, transparent), else null. */
function parseColor(input: unknown): Rgba | null {
  if (typeof input !== 'string') return null;
  const text = input.trim().toLowerCase();
  if (text === 'white') return rgba(255, 255, 255);
  if (text === 'black') return rgba(0, 0, 0);
  if (text === 'transparent') return rgba(0, 0, 0, 0);
  if (HEX.test(text)) {
    let hex = text.slice(1);
    if (hex.length < 6) hex = [...hex].map(c => c + c).join('');
    const at = (i: number): number => parseInt(hex.slice(i, i + 2), 16);
    return rgba(at(0), at(2), at(4), hex.length === 8 ? at(6) / 255 : 1);
  }
  const call = /^(rgba?|hsla?)\(([^()]*)\)$/.exec(text);
  if (!call) return null;
  const args = call[2].trim().split(/\s*[,/]\s*|\s+/);
  if (args.length < 3 || args.length > 4) return null;
  const a = args.length === 4 ? part(args[3], 1) : 1;
  if (Number.isNaN(a)) return null;
  if (call[1].startsWith('rgb')) {
    const [r, g, b] = args.slice(0, 3).map(v => part(v, 255));
    return [r, g, b].some(Number.isNaN) ? null : rgba(byte(r), byte(g), byte(b), clamp(a, 0, 1));
  }
  const h = hue(args[0]);
  // In the space syntax saturation and lightness may be plain numbers out of 100.
  const [s, l] = args.slice(1, 3).map(v => part(v.endsWith('%') ? v : `${v}%`, 1));
  return [h, s, l].some(Number.isNaN) ? null : fromHsl(h, clamp(s, 0, 1), clamp(l, 0, 1), clamp(a, 0, 1));
}

/** parseColor of a colour that must be one (a theme's, or one made here); throws for anything else. */
function themeColor(value: unknown): Rgba {
  const color = parseColor(value);
  if (!color) throw new Error(`Not a colour: ${String(value)}`);
  return color;
}

const hex2 = (v: number): string => byte(v).toString(16).padStart(2, '0');
const toHex = (c: Rgba): string => `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}${c.a < 1 ? hex2(c.a * 255) : ''}`;
const round3 = (v: number): number => Math.round(v * 1000) / 1000;
const toFunction = (c: Rgba): string => (c.a < 1 ? `rgba(${c.r}, ${c.g}, ${c.b}, ${round3(c.a)})` : `rgb(${c.r}, ${c.g}, ${c.b})`);
const withAlpha = (c: Rgba, a: number): Rgba => rgba(c.r, c.g, c.b, clamp(a, 0, 1));
/** `top` painted over the opaque `under`. */
const over = (top: Rgba, under: Rgba): Rgba => {
  const mixed = (k: 'r' | 'g' | 'b'): number => byte(top[k] * top.a + under[k] * (1 - top.a));
  return top.a >= 1 ? top : rgba(mixed('r'), mixed('g'), mixed('b'));
};

const linear = (v: number): number => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const gamma = (v: number): number => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
const luminance = (c: Rgba): number => 0.2126 * linear(c.r) + 0.7152 * linear(c.g) + 0.0722 * linear(c.b);
const ratio = (a: Rgba, b: Rgba): number => {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

// OKLab: a perceptual space, so that steps of lightness look even and hues hold.
function toLab(c: Rgba): Lab {
  const r = linear(c.r);
  const g = linear(c.g);
  const b = linear(c.b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return {
    L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    A: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    B: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

function linearRgb({ L, A, B }: Lab): [number, number, number] {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

const inGamut = (lab: Lab): boolean => linearRgb(lab).every(v => v >= -0.0001 && v <= 1.0001);

/** The sRGB colour of an OKLab one; outside sRGB it loses chroma, not lightness or hue. */
function fromLab(lab: Lab, a: number = 1): Rgba {
  let shown = lab;
  if (!inGamut(lab)) {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 14; i++) {
      const k = (lo + hi) / 2;
      if (inGamut({ L: lab.L, A: lab.A * k, B: lab.B * k })) lo = k;
      else hi = k;
    }
    shown = { L: lab.L, A: lab.A * lo, B: lab.B * lo };
  }
  const [r, g, b] = linearRgb(shown).map(v => byte(gamma(clamp(v, 0, 1))));
  return rgba(r, g, b, a);
}

const toLch = (c: Rgba): Lch => {
  const { L, A, B } = toLab(c);
  return { L, C: Math.hypot(A, B), h: ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360 };
};
const fromLch = ({ L, C, h }: Lch, a: number = 1): Rgba => fromLab({ L, A: C * Math.cos((h * Math.PI) / 180), B: C * Math.sin((h * Math.PI) / 180) }, a);
const mixLab = (x: Lab, y: Lab, t: number): Lab => ({ L: x.L + (y.L - x.L) * t, A: x.A + (y.A - x.A) * t, B: x.B + (y.B - x.B) * t });
const mix = (x: Rgba, y: Rgba, t: number): Rgba => fromLab(mixLab(toLab(x), toLab(y), t));

/**
 * The colour `at(t)` for the smallest t in 0..1 that reads at `min` against
 * every one of `backs`; at(1) when none does.
 */
function readable(at: (t: number) => Rgba, backs: Rgba[], min: number): Rgba {
  const ok = (c: Rgba): boolean => backs.every(back => ratio(c, back) >= min);
  if (ok(at(0))) return at(0);
  if (!ok(at(1))) return at(1);
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 16; i++) {
    const t = (lo + hi) / 2;
    if (ok(at(t))) hi = t;
    else lo = t;
  }
  return at(hi);
}

/** `color`, moved toward black or white (keeping its hue) as far as it must to read at `min`. */
function legible(color: Rgba, backs: Rgba[], min: number, light: boolean): Rgba {
  const lch = toLch(color);
  const end = light ? 0 : 1;
  return readable(t => (t === 0 ? color : fromLch({ ...lch, L: lch.L + (end - lch.L) * t }, color.a)), backs, min);
}

/** The contrast (WCAG, 1 to 21) of a colour on an opaque one. */
function contrastRatio(foreground: string, background: string): number {
  const back = parseColor(background);
  const front = parseColor(foreground);
  return back && front ? ratio(over(front, back), back) : 1;
}

const ON_LIGHT = themeColor(APP_BACKGROUND);

/**
 * The colour of text on a solid fill (an accent button, a status chip):
 * white where white reads, as the app has it, else near-black. `backdrop` is
 * what is under a translucent fill.
 */
function readableOn(fill: string, backdrop: string = APP_BACKGROUND): string {
  const parsed = parseColor(fill);
  if (!parsed) return '#ffffff';
  const solid = over(parsed, parseColor(backdrop) || ON_LIGHT);
  const white = ratio(WHITE, solid);
  return white >= 3 || white >= ratio(ON_LIGHT, solid) ? '#ffffff' : APP_BACKGROUND;
}

// ── A theme's base colours ─────────────────────────────────────────

const bases = new Map<string, Base>(); // id → what the mapping and the palettes start from, made once

function baseOf(theme: AppTheme): Base {
  let base: Base | undefined = bases.get(theme.id);
  if (base) return base;
  const light = isLight(theme);
  const hc = isHighContrast(theme);
  const bg = withAlpha(themeColor(theme.colors['editor.background']), 1);
  const fg = over(themeColor(theme.colors['editor.foreground']), bg);
  const end = light ? BLACK : WHITE;
  // The two steps above the window's background: the side bar's and the raised surfaces'.
  const surface1 = hc ? bg : mix(bg, fg, 0.035);
  const surface2 = mix(bg, fg, hc ? 0.06 : 0.08);
  const backs = [bg, surface2];
  const text = readable(t => (t === 0 ? fg : mix(fg, end, t)), backs, hc ? 7 : 4.6);
  const strong = mix(text, end, 0.6);
  // App lightness → theme colour, in order: [lightness in today's palette, colour].
  const anchors: [number, Rgba][] = [
    [0, light ? bg : mix(bg, BLACK, 0.35)],
    [0.165, light ? bg : mix(bg, BLACK, 0.12)],
    [0.181, bg], //        #111118, the window
    [0.212, surface1], //  #18181f, the side bar
    [0.245, surface2], //  #1e1e2e, raised
    [0.34, mix(bg, text, 0.2)], //  solid borders
    [0.415, mix(bg, text, 0.3)],
  ];
  // The text steps, each with the least contrast it keeps on both surfaces.
  const steps: [number, number, number][] = [
    [0.458, 0.4, hc ? 4.5 : 2.3], //  #55556a, faint
    [0.532, 0.52, hc ? 5.5 : 3.1], // #6a6a80, dim
    [0.59, 0.6, hc ? 6 : 3.5], //     #7a7a90, dim
    [0.66, 0.7, hc ? 7 : 4], //       #9090a8, muted
    [0.765, 0.83, hc ? 7 : 4.5], //   #b0b0c4, secondary
  ];
  const most = Math.min(...backs.map(back => ratio(text, back)));
  let least = 0;
  for (const [L, t, min] of steps) {
    // The step takes the share of the text's contrast it has in the app (the same on light themes
    // as on dark ones, which equal steps of lightness would not give), never less than its least.
    const start = readable(u => mix(bg, text, u), [bg], ratio(text, bg) ** t);
    least = Math.min(Math.max(least, min), most);
    anchors.push([L, readable(u => (u === 0 ? start : mix(start, text, u)), backs, least)]);
  }
  anchors.push([0.865, text], [1, strong]);
  const contrastBorder = hc ? parseColor(theme.colors.contrastBorder || theme.colors.focusBorder) : null;
  base = {
    light, hc, bg, fg, end, surface1, surface2, backs, text, strong, contrastBorder,
    anchors: anchors.map(([L, color]): [number, Lab] => [L, toLab(color)]),
  };
  bases.set(theme.id, base);
  return base;
}

/** The theme's grey for a grey of the app of lightness L. */
function neutral(base: Base, L: number): Lab {
  const { anchors } = base;
  let i = 1;
  while (i < anchors.length - 1 && anchors[i][0] < L) i++;
  const [fromL, from] = anchors[i - 1];
  const [toL, to] = anchors[i];
  return mixLab(from, to, clamp((L - fromL) / (toL - fromL), 0, 1));
}

// ── Accent ─────────────────────────────────────────────────────────

const accents = new Map<string, string>(); // id → the theme's accent

/** The theme's own accent: its badge, active tab, focus or button colour that is a colour, else its function or keyword colour. */
function accentOf(theme: AppTheme | null): string {
  if (!theme) return DEFAULT_ACCENT;
  let accent = accents.get(theme.id);
  if (accent) return accent;
  const base = baseOf(theme);
  const candidates = [
    ...['activityBarBadge.background', 'tab.activeBorderTop', 'tab.activeBorder', 'focusBorder', 'button.background']
      .map(key => theme.colors[key]),
    theme.syntax.function, theme.syntax.keyword,
  ].map(parseColor).filter((c): c is Rgba => c !== null).map(c => over(c, base.bg));
  // No grey, and nothing that all but vanishes on the background.
  const found = candidates.find(c => toLch(c).C >= NEUTRAL_CHROMA && ratio(c, base.bg) >= 1.5) || candidates[candidates.length - 1];
  accent = toHex(legible(found, [base.bg], 3, base.light));
  accents.set(theme.id, accent);
  return accent;
}

// ── Recolouring ────────────────────────────────────────────────────

const BORDER_PROPERTY = /^(?:border|outline|column-rule)(?:-|$)|-border(?:-color)?$/;
const kebab = (name: unknown): string => String(name).replace(/[A-Z]/g, c => `-${c.toLowerCase()}`).toLowerCase();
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
    if (j > i) { i = j - 1; continue; }
    if (text[i] === '(') depth++;
    else if (text[i] === ')' && --depth === 0) return i + 1;
  }
  return text.length;
}

/**
 * Where a colour of the app's style sheets sits, and what it is: what a theme
 * paints there depends only on this, and on the theme.
 * - `plain`, `border`: a literal colour (`text`), mapped as a colour of a border or not;
 * - `onFill`: grey, white or black text (`text`, of alpha `alpha`) on a solid fill: whatever reads on
 *   that fill (the accent, or the literal colour `fill.color`);
 * - `accentDecl`: the value of `--accent`, which becomes the theme's accent;
 * - `scheme`: the `dark` of `color-scheme`, which light themes make `light`.
 */
type Slot =
  | { kind: 'plain'; text: string }
  | { kind: 'border'; text: string }
  | { kind: 'onFill'; text: string; alpha: number; fill: { accent: true } | { color: string } }
  | { kind: 'accentDecl'; text: string }
  | { kind: 'scheme'; text: string };

/** A colour of a style sheet: css.slice(start, end) is its slot's text. */
interface Use { start: number; end: number; slot: Slot }

/** The literal colours of a declaration's value, `offset` being where the value starts: each one's span and slot. */
function scanValue(value: string, offset: number, slotOf: (color: string) => Slot, uses: Use[]): void {
  let i = 0;
  const word = /[A-Za-z0-9_\\-]+/y;
  const hash = /#[0-9A-Za-z_-]+/y;
  const use = (from: number, to: number, color: string): void => {
    uses.push({ start: offset + from, end: offset + to, slot: slotOf(color) });
  };
  while (i < value.length) {
    const quoted = skipQuoted(value, i);
    if (quoted > i) { i = quoted; continue; }
    hash.lastIndex = i;
    const h = hash.exec(value);
    if (h) {
      if (HEX.test(h[0])) use(i, hash.lastIndex, h[0]);
      i = hash.lastIndex;
      continue;
    }
    word.lastIndex = i;
    const w = word.exec(value);
    if (!w) { i++; continue; }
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
  if (mixed) return Number(mixed[1]) >= 60 && !/transparent/.test(mixed[2]) ? { accent: true } : null;
  const c = parseColor(text);
  if (!c || c.a < 0.85) return null;
  if (c.r === 255 && c.g === 255 && c.b === 255 && c.a === 1) return { paper: true };
  if (isAccentLiteral(c)) return { accent: true };
  return toLch(c).C >= 0.08 ? { color: text } : null;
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
  const stack: Block[] = [block('')];

  function declare(start: number, end: number): void {
    const m = DECLARATION.exec(css.slice(start, end));
    if (!m) return;
    const valueStart = start + m[1].length + m[2].length + m[3].length;
    stack[stack.length - 1].declarations.push({ property: m[2].toLowerCase(), value: m[4], start: valueStart, end });
  }

  function finish({ selector, declarations }: Block): void {
    const selectors = selector.replace(/\/\*[\s\S]*?\*\//g, '').split(',').map(s => s.trim().replace(/\s+/g, ' '));
    const background = declarations.filter(d => d.property === 'background' || d.property === 'background-color').pop();
    let fill: FillInfo | null | undefined = null;
    if (background) {
      fill = fillOf(background.value);
      for (const s of selectors) if (s && s.search(STATES) < 0) fills.set(s, fill);
    } else if (selector) {
      const inherited = selectors.map(s => (s.search(STATES) < 0 ? null : fills.get(s.replace(STATES, ''))));
      if (inherited.every(f => f && !f.paper)) fill = inherited[0];
    }
    for (const { property, value, start, end } of declarations) {
      if (SKIPPED.test(property)) continue;
      const isText = property === 'color' || property === '-webkit-text-fill-color';
      if (fill && fill.paper && (isText || property === 'background' || property === 'background-color')) continue;
      if (property === 'color-scheme') {
        // The browser's own controls and scroll bars.
        const dark = /^(\s*)(dark)\b/i.exec(value);
        if (dark) uses.push({ start: start + dark[1].length, end: start + dark[0].length, slot: { kind: 'scheme', text: dark[2] } });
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
          scanValue(value, start, text => ({ kind: 'onFill', text, alpha: color.a, fill: on }), uses);
        } else {
          const border = BORDER_PROPERTY.test(kebab(property));
          scanValue(value, start, text => (border ? { kind: 'border', text } : { kind: 'plain', text }), uses);
        }
      }
    }
  }

  if (!/[{};:]/.test(css)) {
    scanValue(css, 0, plain, uses);
    return uses;
  }
  let start = 0;
  let depth = 0;
  for (let i = 0; i < css.length; i++) {
    const quoted = skipQuoted(css, i);
    if (quoted > i) { i = quoted - 1; continue; }
    const c = css[i];
    if (c === '(') depth++;
    else if (c === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0 && (c === '{' || c === ';' || c === '}')) {
      if (c === '{') stack.push(block(css.slice(start, i)));
      else {
        declare(start, i);
        if (c === '}' && stack.length > 1) stack.splice(-1).forEach(finish);
      }
      start = i + 1;
    }
  }
  // A value on its own ("0 0 4px rgba(0,0,0,.4)") has no property.
  if (stack.length === 1 && !stack[0].declarations.length && start === 0 && !DECLARATION.test(css)) {
    scanValue(css, 0, plain, uses);
    return uses;
  }
  declare(start, css.length);
  while (stack.length) stack.splice(-1).forEach(finish);
  return uses.sort((a, b) => a.start - b.start);
}

/** What a theme's recolor needs beside its colour mapping. */
interface Painter { recolor: Recolor; accent: Rgba; bg: string; light: boolean }
const painters = new WeakMap<Recolor, Painter>();

/** What `painter` puts in a slot. */
function paintSlot(slot: Slot, { recolor, accent, bg, light }: Painter): string {
  switch (slot.kind) {
    case 'plain': return recolor.color(slot.text);
    case 'border': return recolor.color(slot.text, 'border');
    case 'onFill': {
      const under = 'accent' in slot.fill ? toHex(accent) : recolor.color(slot.fill.color, 'background-color');
      return toHex(withAlpha(themeColor(readableOn(under, bg)), slot.alpha));
    }
    case 'accentDecl': return toHex(accent);
    case 'scheme': return light ? 'light' : slot.text;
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
  return Object.entries(manifest).map(([name, slot]) => `${name}: ${slotColor(theme, slot)};`).join('\n');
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

/**
 * How the app's colours become the theme's: { color(cssColor, property?),
 * text(cssText) }, with the theme's accent. The default theme (null) changes
 * nothing.
 */
function createRecolor(theme: AppTheme | null): Recolor {
  if (!theme) return IDENTITY;
  const key = theme.id;
  const kept = recolors.get(key);
  if (kept) {
    // The most recently used last: the first is the one to forget.
    recolors.delete(key);
    recolors.set(key, kept);
    return kept;
  }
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
        out = same ? value : (/^\s*(?:rgb|hsl)/i.test(value) ? toFunction(next) : toHex(next));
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

// ── Palettes ───────────────────────────────────────────────────────

/**
 * The colours of the regions VS Code paints on their own, with fallbacks for
 * what a theme does not set; null for the default theme. Backgrounds are the
 * theme's, and opaque: a translucent one is painted over what is behind it. A
 * text colour that would not read on its background is adjusted. Selection,
 * hover and borders may be translucent, as the theme has them.
 */
function regionColors(theme: AppTheme): RegionColors;
function regionColors(theme: AppTheme | null): RegionColors | null;
function regionColors(theme: AppTheme | null): RegionColors | null {
  if (!theme) return null;
  const base = baseOf(theme);
  const c = theme.colors;
  const first = (...values: (string | false | undefined)[]): string => values.reduce<string>((found, value) => found || value || '', '');
  const solid = (value: string): Rgba => over(themeColor(value), base.bg);
  const opaque = (value: string, under: string = c['editor.background']): string => (themeColor(value).a >= 1 ? value : toHex(over(themeColor(value), solid(under))));
  const textOn = (value: string, background: string, min: number = 3): string => {
    const back = solid(background);
    const front = over(themeColor(value), back);
    if (ratio(front, back) >= min) return value;
    return toHex(legible(front, [back], min, luminance(back) > 0.18));
  };
  const recolor = createRecolor(theme);
  const background = c['editor.background'];
  const foreground = textOn(c['editor.foreground'], background, 4.5);
  const contrast = base.hc ? c.contrastBorder : undefined;
  // panel.border can be an accent line (Dracula's purple) that VS Code draws around the panel
  // alone: it separates the other regions only when it is as quiet as a separator.
  const quiet = (value: string | undefined): string | undefined => (value && ratio(over(themeColor(value), base.bg), base.bg) < 2.5 ? value : undefined);
  const border = first(contrast, c['sideBar.border'], quiet(c['panel.border']), toHex(mix(base.bg, base.fg, 0.16)));
  const accent = accentOf(theme);
  const sideBar = c['sideBar.background'];
  const listed = c['list.activeSelectionBackground'];
  const listSelection = first(listed, c['editor.selectionBackground']);
  // A high contrast theme outlines a selected row instead of filling it with its editor's solid
  // selection, and a selection all but the side bar's own colour (Solarized Light) would not
  // show: a tint of the accent for both.
  const shows = base.hc ? Boolean(listed) : ratio(over(themeColor(listSelection), solid(sideBar)), solid(sideBar)) >= 1.1;
  const selection = shows ? listSelection : toHex(withAlpha(themeColor(accent), base.hc ? 0.3 : 0.22));
  const selectionSolid = toHex(over(themeColor(selection), solid(sideBar)));
  const selectionText = first(shows && c['list.activeSelectionForeground'], c['sideBar.foreground'], foreground);
  const button = opaque(c['button.background']);
  const buttonText = first(c['button.foreground'], readableOn(button));
  const badge = opaque(first(c['badge.background'], c['activityBarBadge.background'], accent));
  const badgeText = first(c['badge.foreground'], c['activityBarBadge.foreground'], readableOn(badge, background));
  const panel = opaque(c['panel.background']);
  const input = opaque(c['input.background']);
  const widget = opaque(first(c['editorWidget.background'], sideBar));
  const bar = opaque(c['editorGroupHeader.tabsBackground']);
  const activeTab = opaque(c['tab.activeBackground'], bar);
  const inactiveTab = opaque(c['tab.inactiveBackground'], bar);
  const tabText = c['tab.activeForeground'] || foreground;
  return {
    light: base.light,
    highContrast: base.hc,
    background,
    foreground,
    mutedForeground: recolor.color('#8a8aa0'),
    accent,
    border,
    focus: c.focusBorder,
    sidebar: {
      background: sideBar,
      foreground: textOn(c['sideBar.foreground'], sideBar),
      border: first(c['sideBar.border'], border),
    },
    activityBar: {
      background: c['activityBar.background'],
      foreground: textOn(c['activityBar.foreground'], c['activityBar.background']),
      inactiveForeground: first(c['activityBar.inactiveForeground'], recolor.color('#7a7a90')),
      border: first(c['activityBar.border'], border),
    },
    titlebar: {
      background: c['titleBar.activeBackground'],
      foreground: textOn(first(c['titleBar.activeForeground'], c['sideBar.foreground']), c['titleBar.activeBackground']),
      border: first(c['titleBar.border'], border),
    },
    tabs: {
      bar,
      activeBackground: activeTab,
      activeForeground: textOn(tabText, activeTab),
      inactiveBackground: inactiveTab,
      inactiveForeground: textOn(first(c['tab.inactiveForeground'], c['sideBar.foreground']), inactiveTab),
      border: first(c['tab.border'], border),
      activeBorder: first(c['tab.activeBorderTop'], c['tab.activeBorder'], accent),
    },
    statusBar: {
      background: c['statusBar.background'],
      foreground: textOn(c['statusBar.foreground'], c['statusBar.background']),
      border: first(c['statusBar.border'], border),
    },
    panel: { background: panel, foreground: textOn(foreground, panel), border: first(c['panel.border'], border) },
    widget: { background: widget, foreground: textOn(foreground, widget), border: first(c['editorWidget.border'], border) },
    input: {
      background: input,
      foreground: textOn(first(c['input.foreground'], foreground), input),
      border: first(c['input.border'], border),
      placeholder: recolor.color('#6a6a80'),
    },
    button: {
      background: button,
      foreground: textOn(buttonText, button),
      hoverBackground: opaque(first(c['button.hoverBackground'], toHex(mix(themeColor(button), base.fg, 0.12)))),
      border: first(c['button.border'], contrast, 'transparent'),
    },
    badge: { background: badge, foreground: textOn(badgeText, badge) },
    selection: { background: selection, foreground: textOn(selectionText, selectionSolid) },
    hover: { background: first(c['list.hoverBackground'], toHex(withAlpha(base.fg, 0.08))) },
  };
}

/** `selection`, made translucent when text on it would not read. */
function readableSelection(selection: string, text: Rgba, bg: Rgba): string {
  const parsed = themeColor(selection);
  if (ratio(text, over(parsed, bg)) >= 3) return selection;
  return toHex(withAlpha(parsed, parsed.a * 0.35));
}

/** The theme of an xterm.js terminal (ITheme); null for the default theme. */
function terminalPalette(theme: AppTheme): TerminalPalette;
function terminalPalette(theme: AppTheme | null): TerminalPalette | null;
function terminalPalette(theme: AppTheme | null): TerminalPalette | null {
  if (!theme) return null;
  const base = baseOf(theme);
  const c = theme.colors;
  const background = c['terminal.background'] || c['editor.background'];
  const back = over(themeColor(background), base.bg);
  const foreground = toHex(over(themeColor(c['terminal.foreground'] || c['editor.foreground']), back));
  const selection = c['editor.selectionBackground'];
  // High contrast themes keep a solid selection and recolour the text on it, as VS Code does.
  const selected = base.hc
    ? { selectionBackground: selection, selectionForeground: base.light ? '#ffffff' : '#000000' }
    : { selectionBackground: readableSelection(selection, themeColor(foreground), back) };
  const [black, red, green, yellow, blue, magenta, cyan, white, brightBlack, brightRed, brightGreen, brightYellow, brightBlue, brightMagenta, brightCyan, brightWhite] = theme.ansi;
  return {
    background, foreground, cursor: toHex(over(themeColor(c['editorCursor.foreground'] || foreground), back)), cursorAccent: background, ...selected,
    selectionInactiveBackground: c['editor.inactiveSelectionBackground'] || toHex(withAlpha(themeColor(selected.selectionBackground), themeColor(selected.selectionBackground).a * 0.6)),
    black, brightBlack, red, brightRed, green, brightGreen, yellow, brightYellow, blue, brightBlue, magenta, brightMagenta, cyan, brightCyan, white, brightWhite,
  };
}

// Which of a theme's syntax colours each kind of code takes: Lezer tags
// ("name" or "modifier(name)", see lezerTags), the same for the editors
// (CodeMirror's HighlightStyle) and the phone's highlighter.
const CODE_RULES: [CodeKind, string[], CodeTokenStyle?][] = [
  ['keyword', ['keyword', 'operatorKeyword', 'modifier', 'self']],
  ['control', ['controlKeyword', 'moduleKeyword']],
  ['variable', ['name', 'deleted', 'character', 'macroName', 'propertyName', 'definition(name)']],
  ['string', ['processingInstruction', 'string', 'inserted', 'special(string)', 'attributeValue', 'monospace']],
  ['function', ['function(variableName)', 'function(propertyName)', 'function(definition(variableName))', 'labelName', 'annotation']],
  ['constant', ['color', 'constant(name)', 'standard(name)', 'atom', 'bool', 'special(variableName)']],
  ['type', ['typeName', 'className', 'namespace']],
  ['number', ['number', 'changed']],
  ['operator', ['operator']],
  ['tag', ['tagName']],
  ['attribute', ['attributeName']],
  ['regex', ['url', 'escape', 'regexp']],
  ['comment', ['comment'], { fontStyle: 'italic' }],
  ['comment', ['meta']],
  ['foreground', ['separator']],
  [null, ['strong'], { fontWeight: 'bold' }],
  [null, ['emphasis'], { fontStyle: 'italic' }],
  ['regex', ['link'], { textDecoration: 'underline' }],
  ['keyword', ['heading'], { fontWeight: 'bold' }],
  ['invalid', ['invalid']],
  [null, ['strikethrough'], { textDecoration: 'line-through' }],
];

/** The style of each kind of code: the theme's colour, comments in italics. */
const tokenStyles = (s: AppTheme['syntax']): Record<SyntaxKind, CodeTokenStyle> => ({
  comment: { color: s.comment, fontStyle: 'italic' }, keyword: { color: s.keyword }, control: { color: s.control }, string: { color: s.string },
  number: { color: s.number }, constant: { color: s.constant }, function: { color: s.function }, variable: { color: s.variable }, type: { color: s.type },
  operator: { color: s.operator }, tag: { color: s.tag }, attribute: { color: s.attribute }, regex: { color: s.regex }, invalid: { color: s.invalid },
});

/**
 * The colours of the editors and of highlighted code; null for the default
 * theme. `tokens` has a style per kind of code, `rules` the same by Lezer tag.
 */
function editorPalette(theme: AppTheme): EditorPalette;
function editorPalette(theme: AppTheme | null): EditorPalette | null;
function editorPalette(theme: AppTheme | null): EditorPalette | null {
  if (!theme) return null;
  const base = baseOf(theme);
  const c = theme.colors;
  const accent = themeColor(accentOf(theme));
  const background = c['editor.background'];
  const foreground = toHex(base.fg);
  const selection = readableSelection(c['editor.selectionBackground'], base.fg, base.bg);
  const faded = (color: string, k: number): string => toHex(withAlpha(themeColor(color), themeColor(color).a * k));
  // The line of the cursor is drawn over the selection, so it must let it show:
  // an opaque colour becomes the translucent one that looks the same on the background.
  let lineHighlight = c['editor.lineHighlightBackground'] || toHex(withAlpha(base.fg, 0.05));
  const line = themeColor(lineHighlight);
  if (line.a >= 1) {
    const twice = (k: 'r' | 'g' | 'b'): number => byte(line[k] * 2 - base.bg[k]);
    lineHighlight = toHex(rgba(twice('r'), twice('g'), twice('b'), 0.5));
  }
  const widgetBackground = c['editorWidget.background'] || c['sideBar.background'];
  const border = c.contrastBorder || c['editorWidget.border'] || c['panel.border'] || toHex(mix(base.bg, base.fg, 0.16));
  const lineNumber = c['editorLineNumber.foreground'] || toHex(mix(base.bg, base.fg, 0.45));
  return {
    dark: !base.light,
    background,
    foreground,
    cursor: c['editorCursor.foreground'] || foreground,
    selection,
    selectionInactive: c['editor.inactiveSelectionBackground'] || faded(selection, 0.6),
    selectionMatch: faded(selection, 0.5),
    lineHighlight,
    gutterBackground: background,
    lineNumber,
    lineNumberActive: c['editorLineNumber.activeForeground'] || foreground,
    indentGuide: c['editorIndentGuide.background'] || toHex(withAlpha(base.fg, 0.14)),
    matchingBracket: toHex(withAlpha(base.fg, 0.18)),
    searchMatch: toHex(withAlpha(accent, 0.25)),
    searchMatchSelected: toHex(withAlpha(accent, 0.45)),
    markedLine: toHex(withAlpha(accent, 0.22)),
    accent: toHex(accent),
    border,
    widget: { background: widgetBackground, foreground, border },
    tokens: tokenStyles(theme.syntax),
    rules: CODE_RULES.map(([kind, tags, extra]) => ({
      tags: [...tags],
      style: { ...(kind ? { color: kind === 'foreground' ? foreground : theme.syntax[kind] } : null), ...extra },
    })),
  };
}

/** The rules of editorPalette without a theme's colours, in the same order: { kind, tags }. */
function codeRules(): { kind: CodeKind; tags: string[] }[] {
  return CODE_RULES.map(([kind, tags]) => ({ kind, tags: [...tags] }));
}

/** The Lezer tags a rule of editorPalette names, from @lezer/highlight's `tags`. */
function lezerTags<Tag>(names: readonly string[], tags: Readonly<Record<string, unknown>>): Tag[];
function lezerTags(names: readonly string[], tags: Readonly<Record<string, unknown>>): unknown[] {
  return names.map(function tag(name: string): unknown {
    const call = /^(\w+)\((.+)\)$/.exec(name);
    const found = tags[call?.[1] ?? name];
    if (!call) return found;
    if (typeof found !== 'function') throw new TypeError(`Not a modifier of tags: ${name}`);
    return found.call(tags, tag(call[2]));
  });
}

const LICENSE_NOTICES = DATA.LICENSE_NOTICES;

export type {
  AppThemeType, AppThemeInfo, SyntaxKind, AppTheme, Recolor, Region, RegionColors, TerminalPalette,
  CodeTokenStyle, CodeRule, EditorPalette, Slot, Use,
};

export {
  DEFAULT_THEME_ID,
  DEFAULT_THEME_NAME,
  DEFAULT_ACCENT,
  LICENSE_NOTICES,
  listAppThemes,
  getAppTheme,
  isLight,
  accentOf,
  createRecolor,
  regionColors,
  terminalPalette,
  editorPalette,
  codeRules,
  lezerTags,
  readableOn,
  contrastRatio,
  parseColor,
  scanColors,
  slotColor,
  themeVariables,
};
