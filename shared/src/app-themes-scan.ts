// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Finding the colours of a style sheet, a list of declarations or a single value, and what each one is there for
// (part of app-themes.ts). No DOM, no Node.
import { HEX, parseColor, toLch } from './app-themes-color';
import { NEUTRAL_CHROMA } from './app-themes-base';
import type { Rgba, FillInfo, Decl, Block, Slot, Use } from './app-themes-types';

const BORDER_PROPERTY = /^(?:border|outline|column-rule)(?:-|$)|-border(?:-color)?$/;
const kebab = (name: unknown): string =>
  String(name)
    .replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)
    .toLowerCase();
/** Whether the three channels of a colour are all `level`: pure black or white. */
const isPure = (c: Rgba, level: number): boolean => c.r === level && c.g === level && c.b === level;
const isAccentLiteral = (c: Rgba): boolean => c.r === 128 && c.g === 136 && c.b === 255;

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
  let i = open;
  while (i < text.length) {
    const quoted = skipQuoted(text, i);
    if (quoted > i) {
      i = quoted;
      continue;
    }
    if (text[i] === '(') depth++;
    else if (text[i] === ')' && --depth === 0) return i + 1;
    i++;
  }
  return text.length;
}

// ── The colours of a value ─────────────────────────────────────────

/** A value being read, where it starts in the sheet, and where the colours found in it go. */
interface Reading {
  value: string;
  offset: number;
  slotOf: (color: string) => Slot;
  uses: Use[];
}

// nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- one class repeated, tried at one place only (sticky), with nothing after it to backtrack for
const WORD = /[A-Za-z0-9_\\-]+/y;
// nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- a # and one class repeated, tried at one place only (sticky): nothing to backtrack for
const HASH = /#[0-9A-Za-z_-]+/y;

function addUse({ offset, slotOf, uses }: Reading, from: number, to: number, color: string): void {
  uses.push({ start: offset + from, end: offset + to, slot: slotOf(color) });
}

/** The hex colour, or other word after a #, at i: the index after it, or i when there is none. */
function readHash(reading: Reading, i: number): number {
  HASH.lastIndex = i;
  const h = HASH.exec(reading.value);
  if (!h) return i;
  const end = HASH.lastIndex;
  if (HEX.test(h[0])) addUse(reading, i, end, h[0]);
  return end;
}

/** var() at i: the reference stays; a literal colour it falls back on is the app's. */
function readFallback(reading: Reading, i: number, open: number): number {
  const { value, offset, slotOf, uses } = reading;
  const end = closeParen(value, open);
  const call = value.slice(i, end);
  const comma = call.indexOf(',');
  if (comma >= 0) scanValue(call.slice(comma + 1), offset + i + comma + 1, slotOf, uses);
  return end;
}

/** rgb() or hsl() at i. Relative colours and calculated ones are left as they are. */
function readColorCall(reading: Reading, i: number, open: number): number {
  const end = closeParen(reading.value, open);
  const call = reading.value.slice(i, end);
  if (parseColor(call)) addUse(reading, i, end, call);
  return end;
}

/** The call of `name` at i, whose parenthesis is at `open`: returns where the reading goes on. */
function readCall(reading: Reading, name: string, i: number, open: number): number {
  if (name === 'url') return closeParen(reading.value, open);
  if (name === 'var') return readFallback(reading, i, open);
  if (/^(?:rgba?|hsla?)$/.test(name)) return readColorCall(reading, i, open);
  return open; // color-mix(), gradients …: their arguments are read on
}

/** What starts at i: a named colour, a call, another word or a single character. Returns where the reading goes on. */
function readWord(reading: Reading, i: number): number {
  WORD.lastIndex = i;
  const w = WORD.exec(reading.value);
  if (!w) return i + 1;
  const name = w[0].toLowerCase();
  const end = WORD.lastIndex;
  if (reading.value[end] === '(') return readCall(reading, name, i, end);
  if (name === 'white' || name === 'black') addUse(reading, i, end, w[0]);
  return end;
}

/** The literal colours of a declaration's value, `offset` being where the value starts: each one's span and slot. */
function scanValue(value: string, offset: number, slotOf: (color: string) => Slot, uses: Use[]): void {
  const reading: Reading = { value, offset, slotOf, uses };
  let i = 0;
  while (i < value.length) {
    const quoted = skipQuoted(value, i);
    if (quoted > i) {
      i = quoted;
      continue;
    }
    const hashed = readHash(reading, i);
    i = hashed > i ? hashed : readWord(reading, i);
  }
}

// ── The fill of a rule ─────────────────────────────────────────────

/**
 * Where the "!important" a value ends in starts, the blanks before it with it; the value's length when it ends in
 * none. Read from its end: a pattern anchored there takes quadratic time.
 */
function importantAt(value: string): number {
  const text = value.trimEnd();
  if (text.slice(-9).toLowerCase() !== 'important') return value.length;
  const marked = text.slice(0, -9).trimEnd();
  return marked.endsWith('!') ? marked.slice(0, -1).trimEnd().length : value.length;
}
const withoutImportant = (value: string): string => value.slice(0, importantAt(value));
const VAR_ACCENT = /^var\(\s*--accent\s*(?:\)$|,[^()]*\)$)/;
const MIXED_ACCENT = /^color-mix\([^,]+,\s*var\(\s*--accent\s*\)\s+([\d.]+)%\s*,([^()]*)\)$/;

/** A mix of the accent with another colour fills as the accent when it is mostly it, and not see-through. */
function mixedFill([, share, rest = '']: RegExpExecArray): FillInfo | null {
  return Number(share) >= 60 && !rest.includes('transparent') ? { accent: true } : null;
}

function colorFill(text: string): FillInfo | null {
  const c = parseColor(text);
  if (!c || c.a < 0.85) return null;
  if (isPure(c, 255) && c.a === 1) return { paper: true };
  if (isAccentLiteral(c)) return { accent: true };
  return toLch(c).C >= 0.08 ? { color: text } : null;
}

/** What a rule fills its box with: 'paper' (literal white), the accent, a solid colour (as written), or nothing to read text on. */
function fillOf(value: string): FillInfo | null {
  const text = withoutImportant(value).trim();
  if (VAR_ACCENT.test(text)) return { accent: true };
  const mixed = MIXED_ACCENT.exec(text);
  return mixed ? mixedFill(mixed) : colorFill(text);
}

// ── Declarations and rules ─────────────────────────────────────────

/** A scan under way: the sheet, the colours found, the rules open and the fill of each rule seen. */
interface Scan {
  css: string;
  uses: Use[];
  fills: Map<string, FillInfo | null>;
  stack: Block[];
}

/** A declaration's name and its colon, read at one place (sticky). */
const DECLARED = /\s*(--[\w-]+|-?[a-zA-Z][\w-]*)(\s*:)/y;

function declaredAt(text: string, from: number): RegExpExecArray | null {
  DECLARED.lastIndex = from;
  return DECLARED.exec(text);
}

// White space, then a comment that opens with "/*/": read at one place (sticky).
const SLASHED = /\s*\/\*\//y;

/**
 * The declaration after a later end of the comment that opens at `open`, the nearest end first. The "*\/" inside a
 * "/*\/" that follows one of those ends opens a comment there: it is tried after all the others, the last one first.
 */
function declaredPast(text: string, open: number): RegExpExecArray | null {
  const held: number[] = [];
  let close = text.indexOf('*/', open + 2);
  while (close >= 0) {
    const found = declaredAt(text, close + 2);
    if (found) return found;
    SLASHED.lastIndex = close + 2;
    // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- sticky: read from one place only, and its one repetition, of spaces, cannot match what follows it
    if (SLASHED.test(text)) {
      close = SLASHED.lastIndex - 2;
      held.push(close);
    }
    close = text.indexOf('*/', close + 1);
  }
  held.reverse();
  for (const end of held) {
    const found = declaredAt(text, end + 2);
    if (found) return found;
  }
  return null;
}

/**
 * The property a piece of a sheet declares and where its value starts, or null when it declares none. White space
 * and comments may lead the name; a comment that leads it may also be taken to end at any later end of a comment.
 */
function declarationOf(text: string): { property: string; valueAt: number } | null {
  const open = text.search(/\S/);
  const found = declaredAt(text, 0) ?? (text.startsWith('/*', open) ? declaredPast(text, open) : null);
  if (!found) return null;
  const [whole, property = ''] = found;
  return { property, valueAt: found.index + whole.length };
}

/** Adds the declaration css.slice(start, end) holds, if it is one, to the open rule. */
function declare({ css, stack }: Scan, start: number, end: number): void {
  const piece = css.slice(start, end);
  const found = declarationOf(piece);
  if (!found) return;
  const declaration: Decl = { property: found.property.toLowerCase(), value: piece.slice(found.valueAt), start: start + found.valueAt, end };
  // The open rule is the last one of the stack.
  for (const open of stack.slice(-1)) open.declarations.push(declaration);
}

// Properties a theme never paints, beside the custom properties of fonts.
const SKIPPED_PROPERTIES: ReadonlySet<string> = new Set([
  'mask',
  '-webkit-mask',
  'mask-image',
  '-webkit-mask-image',
  'font',
  'font-family',
  'content',
  'src',
  'animation',
  'animation-name',
  'transition',
  'transition-property',
  'will-change',
  'grid',
  'grid-area',
  'grid-template',
  'grid-template-areas',
  'counter-reset',
  'counter-increment',
  'quotes',
]);
const isSkipped = (property: string): boolean => SKIPPED_PROPERTIES.has(property) || (property.startsWith('--') && property.includes('font', 2));
const STATES = /:(?:hover|focus-visible|focus-within|focus|active|disabled)\b/g;
const isBackground = (property: string): boolean => property === 'background' || property === 'background-color';

/** Keeps `fill` for each selector that is not a state of an element. */
function keepFill(fills: Scan['fills'], selectors: string[], fill: FillInfo | null): FillInfo | null {
  for (const s of selectors) if (s && s.search(STATES) < 0) fills.set(s, fill);
  return fill;
}

/** The fill a rule of states (:hover and the like) takes from the rules of its elements, when each has one. */
function inheritedFill(fills: Scan['fills'], selectors: string[]): FillInfo | null | undefined {
  const inherited = selectors.map((s) => (s.search(STATES) < 0 ? null : fills.get(s.replace(STATES, ''))));
  return inherited.every((f) => f && !f.paper) ? inherited[0] : null;
}

/** The fill of a rule that closed: its own background, which is kept, else what it inherits. */
function ruleFill(fills: Scan['fills'], { selector, declarations }: Block): FillInfo | null | undefined {
  const selectors = selector
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(',')
    .map((s) => s.trim().replace(/\s+/g, ' '));
  const background = declarations.filter((d) => isBackground(d.property)).pop();
  if (background) return keepFill(fills, selectors, fillOf(background.value));
  return selector ? inheritedFill(fills, selectors) : null;
}

/** color-scheme: dark, for the browser's own controls and scroll bars. */
function schemeUse(uses: Use[], { value, start }: Decl): void {
  const dark = /^(\s*)(dark)\b/i.exec(value);
  if (!dark) return;
  const [found, space = '', word = ''] = dark;
  uses.push({ start: start + space.length, end: start + found.length, slot: { kind: 'scheme', text: word } });
}

/** --accent declared: all of its value, but !important, is the theme's accent. */
function accentUse({ css, uses }: Scan, { value, start, end }: Decl): void {
  const from = start + value.length - value.trimStart().length;
  const to = end - (value.length - importantAt(value));
  uses.push({ start: from, end: Math.max(from, to), slot: { kind: 'accentDecl', text: css.slice(from, Math.max(from, to)) } });
}

/** The colours of any other declaration; `under` is the fill its text is on, for a declaration of a text colour. */
function valueUses({ uses }: Scan, { property, value, start }: Decl, under: FillInfo | null | undefined): void {
  const color = under ? parseColor(withoutImportant(value)) : null;
  if (under && color && color.a > 0 && toLch(color).C < NEUTRAL_CHROMA) {
    // Grey, white or black text on a solid fill: whatever reads on the fill as it is now.
    const on: { accent: true } | { color: string } = under.color ? { color: under.color } : { accent: true };
    scanValue(value, start, (text) => ({ kind: 'onFill', text, alpha: color.a, fill: on }), uses);
    return;
  }
  const border = BORDER_PROPERTY.test(kebab(property));
  scanValue(value, start, (text) => (border ? { kind: 'border', text } : { kind: 'plain', text }), uses);
}

function paintDeclaration(scan: Scan, declaration: Decl, fill: FillInfo | null | undefined): void {
  const { property } = declaration;
  if (isSkipped(property)) return;
  const isText = property === 'color' || property === '-webkit-text-fill-color';
  // Paper is left as it is, with the text on it.
  if (fill?.paper && (isText || isBackground(property))) return;
  if (property === 'color-scheme') schemeUse(scan.uses, declaration);
  else if (property === '--accent') accentUse(scan, declaration);
  else valueUses(scan, declaration, isText ? fill : null);
}

/** Gives the slots of a rule that closed. */
function finish(scan: Scan, closed: Block): void {
  const fill = ruleFill(scan.fills, closed);
  for (const declaration of closed.declarations) paintDeclaration(scan, declaration, fill);
}

// ── The sheet ──────────────────────────────────────────────────────

const block = (selector: string): Block => ({ selector, declarations: [] });

function depthAfter(depth: number, c: string | undefined): number {
  if (c === '(') return depth + 1;
  return c === ')' ? Math.max(0, depth - 1) : depth;
}

/** What a `{`, `;` or `}` ends, from `start`: a selector, or a declaration and, at `}`, its rule. */
function endPiece(scan: Scan, mark: string, start: number, end: number): void {
  if (mark === '{') {
    scan.stack.push(block(scan.css.slice(start, end)));
    return;
  }
  declare(scan, start, end);
  if (mark === '}' && scan.stack.length > 1) scan.stack.splice(-1).forEach((closed) => finish(scan, closed));
}

/** Reads the rules and declarations of the sheet; returns where its last piece, which no mark ends, starts. */
function readRules(scan: Scan): number {
  const { css } = scan;
  let start = 0;
  let depth = 0;
  let i = 0;
  while (i < css.length) {
    const quoted = skipQuoted(css, i);
    if (quoted > i) {
      i = quoted;
      continue;
    }
    const c = css[i];
    depth = depthAfter(depth, c);
    if (depth === 0 && (c === '{' || c === ';' || c === '}')) {
      endPiece(scan, c, start, i);
      start = i + 1;
    }
    i++;
  }
  return start;
}

/** The colours of a value on its own, which has no property. */
function valueAlone(value: string): Use[] {
  const uses: Use[] = [];
  scanValue(value, 0, (color) => ({ kind: 'plain', text: color }), uses);
  return uses;
}

/**
 * The colours a theme paints in a style sheet, a list of declarations or a
 * single value, in the order of the source. The same for every theme: paper
 * fills (literal white) and the properties a theme never paints (fonts,
 * content, animations …) have none.
 */
function scanColors(css: string): Use[] {
  if (!/[{};:]/.test(css)) return valueAlone(css);
  const root = block('');
  // selector → the fill of its rule, for its :hover and the like
  const scan: Scan = { css, uses: [], fills: new Map(), stack: [root] };
  const { stack, uses } = scan;
  const start = readRules(scan);
  // A value on its own ("0 0 4px rgba(0,0,0,.4)") has no property.
  if (stack.length === 1 && !root.declarations.length && start === 0 && !declarationOf(css)) return valueAlone(css);
  declare(scan, start, css.length);
  while (stack.length) stack.splice(-1).forEach((closed) => finish(scan, closed));
  return uses.sort((a, b) => a.start - b.start);
}

export { BORDER_PROPERTY, kebab, isPure, isAccentLiteral, scanColors };
