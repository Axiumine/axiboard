// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The colour maths of the app themes (part of app-themes.ts): reading CSS colours, mixing them in OKLab and
// keeping text readable. No DOM, no Node.
import type { Lab, Lch, Rgba } from './app-themes-types';

// The app's own background, the one colour of its palette that the text on a fill is judged by.
const APP_BACKGROUND = '#111118';

// ── Colours ────────────────────────────────────────────────────────

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const byte = (v: number): number => clamp(Math.round(v), 0, 255);
const rgba = (r: number, g: number, b: number, a: number = 1): Rgba => ({ r, g, b, a });
const WHITE = rgba(255, 255, 255);
const BLACK = rgba(0, 0, 0);

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
// A number's digits before its exponent: "12", "12.", "1.5" or ".5".
const MANTISSAS = [/^[+-]?\d+$/, /^[+-]?\d+\.$/, /^[+-]?\d*\.\d+$/];
const EXPONENT = /^[+-]?\d+$/;

function isNumber(text: string): boolean {
  const parts = text.split(/e/i);
  const [mantissa = ''] = parts;
  const exponent = parts.at(1);
  return parts.length <= 2 && MANTISSAS.some((form) => form.test(mantissa)) && (exponent === undefined || EXPONENT.test(exponent));
}

/** A number or a percentage of `whole`; NaN for anything else. */
function part(text: string, whole: number): number {
  const percent = text.endsWith('%');
  const digits = percent ? text.slice(0, -1) : text;
  if (!isNumber(digits)) return NaN;
  return percent ? (Number(digits) / 100) * whole : Number(digits);
}

const DEGREES = { deg: 1, grad: 0.9, rad: 180 / Math.PI, turn: 360 };
const isUnit = (name: string): name is keyof typeof DEGREES => Object.hasOwn(DEGREES, name);

function hue(text: string): number {
  const digits = text.replace(/(?:deg|grad|rad|turn)$/i, '');
  if (!isNumber(digits)) return NaN;
  const unit = text.slice(digits.length).toLowerCase();
  // A hue with no unit is in degrees.
  const degrees = Number(digits) * (isUnit(unit) ? DEGREES[unit] : 1);
  return ((degrees % 360) + 360) % 360;
}

function fromHsl(h: number, s: number, l: number, a: number): Rgba {
  const k = (n: number): number => (n + h / 30) % 12;
  const f = (n: number): number => l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return rgba(byte(f(0) * 255), byte(f(8) * 255), byte(f(4) * 255), a);
}

const NAMED: Record<string, [number, number, number, number]> = { white: [255, 255, 255, 1], black: [0, 0, 0, 1], transparent: [0, 0, 0, 0] };

/** The colour of a text HEX matches. */
function hexColor(text: string): Rgba {
  let hex = text.slice(1);
  if (hex.length < 6) hex = Array.from(hex, (c) => c + c).join('');
  const at = (i: number): number => parseInt(hex.slice(i, i + 2), 16);
  return rgba(at(0), at(2), at(4), hex.length === 8 ? at(6) / 255 : 1);
}

function rgbColor([first, second, third]: [string, string, string], a: number): Rgba | null {
  const channels: [number, number, number] = [part(first, 255), part(second, 255), part(third, 255)];
  const [r, g, b] = channels;
  return channels.some(Number.isNaN) ? null : rgba(byte(r), byte(g), byte(b), clamp(a, 0, 1));
}

function hslColor([first, second, third]: [string, string, string], a: number): Rgba | null {
  const h = hue(first);
  // In the space syntax saturation and lightness may be plain numbers out of 100.
  const share = (v: string): number => part(v.endsWith('%') ? v : `${v}%`, 1);
  const s = share(second);
  const l = share(third);
  return [h, s, l].some(Number.isNaN) ? null : fromHsl(h, clamp(s, 0, 1), clamp(l, 0, 1), clamp(a, 0, 1));
}

/** Three channels, with an alpha or not. */
const isColorArgs = (args: string[]): args is [string, string, string, ...string[]] => args.length === 3 || args.length === 4;

/** The colour of an rgb() or hsl() call, by its name and what is between the parentheses. */
function functionColor(name: string, list: string): Rgba | null {
  // At commas and slashes, then at the spaces of each piece.
  const args = list
    .trim()
    .split(/[,/]/)
    .flatMap((piece) => piece.trim().split(/\s+/));
  if (!isColorArgs(args)) return null;
  const [first, second, third] = args;
  const alpha = args.at(3);
  const a = alpha === undefined ? 1 : part(alpha, 1);
  if (Number.isNaN(a)) return null;
  const channels: [string, string, string] = [first, second, third];
  return name.startsWith('rgb') ? rgbColor(channels, a) : hslColor(channels, a);
}

/** { r, g, b, a } of a literal CSS colour (hex, rgb(), hsl(), white, black, transparent), else null. */
function parseColor(input: unknown): Rgba | null {
  if (typeof input !== 'string') return null;
  const text = input.trim().toLowerCase();
  const named = Object.hasOwn(NAMED, text) ? NAMED[text] : undefined;
  if (named) return rgba(...named);
  if (HEX.test(text)) return hexColor(text);
  const call = /^(rgba?|hsla?)\(([^()]*)\)$/.exec(text);
  if (!call) return null;
  const [, name = '', list = ''] = call;
  return functionColor(name, list);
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

const linear = (v: number): number => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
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
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}

const inGamut = (lab: Lab): boolean => linearRgb(lab).every((v) => v >= -0.0001 && v <= 1.0001);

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
  const [r, g, b] = linearRgb(shown);
  const channel = (v: number): number => byte(gamma(clamp(v, 0, 1)));
  return rgba(channel(r), channel(g), channel(b), a);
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
  const ok = (c: Rgba): boolean => backs.every((back) => ratio(c, back) >= min);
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
  return readable((t) => (t === 0 ? color : fromLch({ ...lch, L: lch.L + (end - lch.L) * t }, color.a)), backs, min);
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

export { ON_LIGHT, HEX, WHITE, BLACK, clamp, byte, rgba, parseColor, themeColor, toHex, toFunction, withAlpha, over, luminance, ratio, toLab, fromLab, toLch, fromLch, mixLab, mix, readable, legible, contrastRatio, readableOn };
