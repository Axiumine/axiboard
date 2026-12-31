// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The colours scripts set on single elements (stars, project and track marks,
// repository colours, tool bullets, charts, the Git graph, risk levels), in
// the app theme's terms. Until R23 an observer of theme-boot.js (the INLINE
// list below) repainted them on the page after they were written; now the
// views write them painted, and draw again at 'app-theme-changed'
// (theme/react.tsx usePainter). A painter does exactly what the observer did:
//  - an element's style is recoloured as a whole, as the page serializes it
//    (createRecolor's text(), so a text on a fill still reads on it), and read
//    back property by property;
//  - a fill or stroke attribute is one colour (createRecolor's color()).
// The default theme changes nothing.
import type { CSSProperties } from 'react';
import type { AppTheme, Recolor } from '../../../shared/src/app-themes';
import type { AccentColorApi, AppFontApi, AppThemeApi, AppThemesApi } from './types';
import { present } from '../../common/present';

/** What the blocking head script (theme-boot.js) put on window under `name` (AppTheme, AppThemes, AccentColor, AppFont), read now. */
export function headScriptValue(name: 'AppTheme'): AppThemeApi | undefined;
export function headScriptValue(name: 'AppThemes'): AppThemesApi | undefined;
export function headScriptValue(name: 'AccentColor'): AccentColorApi | undefined;
export function headScriptValue(name: 'AppFont'): AppFontApi | undefined;
export function headScriptValue(name: string): unknown;
export function headScriptValue(name: string): unknown {
  return Reflect.get(window, name) as unknown;
}

/** The elements whose colours scripts set (what the INLINE observer painted). */
export const INLINE_COLORED = ['.session-pin', '.pane-pin', '.proj-mark', '.pane-tag', '.pane-sec', '.tcard-name', '.ws-trow-dot', '.jsonl-tool-bullet', '.pm-dot', '.pm-slice', '.pr-label', '.fp-toolbar-btn', '[style*="--repo-color"]', '[style*="--kn-risk"]', '.gg-graph-svg [fill]', '.gg-graph-svg [stroke]'].join(
  ', ',
);

/** The attributes the observer painted besides style. */
export const PAINTED_ATTRIBUTES = ['fill', 'stroke'] as const;

export type Paint = (value: string, property?: string) => string;

export interface Painter {
  /** One colour of the app (an attribute's, a custom property's), in the theme's terms. */
  color: Paint;
  /** An element's inline style, in the theme's terms (the same object for the default theme). */
  style<S extends CSSProperties | undefined>(style: S): S;
  /** Markup whose fill and stroke attributes are the app's colours (the Git graph's SVG). */
  markup(html: string): string;
}

type Styles = Record<string, unknown>;

const IDENTITY: Painter = Object.freeze({
  color: (value: string) => value,
  style: <S>(style: S): S => style,
  markup: (html: string) => html,
});

const painters = new WeakMap<Recolor, Painter>();

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&#x27;': "'" };
const decode = (text: string) => text.replace(/&(?:amp|lt|gt|quot|#39|#x27);/g, (entity) => present(ENTITIES[entity], 'the character of an entity'));
const encode = (text: string) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

let scratch: HTMLElement | null = null;

/** A detached element whose style declaration serializes and parses as the page's own do. */
function scratchElement(): HTMLElement {
  if (!scratch) scratch = document.createElement('span');
  scratch.removeAttribute('style');
  return scratch;
}

/** The declarations of `entries` as the theme paints them, each property by its name; null when it changes nothing. */
function repaint(recolor: Recolor, entries: readonly [string, string][]): Styles | null {
  const el = scratchElement();
  const declaration = el.style;
  // A property by its camel case name, as React's style objects name it.
  const read = (name: string): unknown => (name.startsWith('--') ? declaration.getPropertyValue(name) : Reflect.get(declaration, name));
  for (const [name, value] of entries) {
    if (name.startsWith('--')) declaration.setProperty(name, value);
    else Reflect.set(declaration, name, value);
  }
  const text = el.getAttribute('style') ?? '';
  const next = recolor.text(text);
  if (next === text) return null;
  el.setAttribute('style', next);
  const painted: Styles = {};
  for (const [name] of entries) painted[name] = read(name);
  return painted;
}

function createPainter(recolor: Recolor): Painter {
  const styles = new Map<string, Styles | null>(); // the declarations' text → the painted values (null: unchanged)
  const markups = new Map<string, string>();
  const color: Paint = (value, property) => recolor.color(value, property);

  function style<S extends CSSProperties | undefined>(input: S): S {
    if (!input) return input;
    const entries = Object.entries(input).filter((entry: [string, unknown]): entry is [string, string] => typeof entry[1] === 'string' && entry[1] !== '');
    if (!entries.length) return input;
    const key = JSON.stringify(entries);
    let painted = styles.get(key);
    if (painted === undefined) {
      painted = repaint(recolor, entries);
      if (styles.size > 2000) styles.clear();
      styles.set(key, painted);
    }
    return painted ? { ...input, ...painted } : input;
  }

  function markup(html: string): string {
    let out = markups.get(html);
    if (out === undefined) {
      out = html.replace(/(\s)(fill|stroke)="([^"]*)"/g, (whole, space: string, name: string, value: string) => {
        const before = decode(value);
        const after = recolor.color(before, name);
        return after === before ? whole : `${space}${name}="${encode(after)}"`;
      });
      if (markups.size > 200) markups.clear();
      markups.set(html, out);
    }
    return out;
  }

  return Object.freeze({ color, style, markup });
}

/** The painter of `theme` (null: the app's own look, which changes nothing). */
export function painterFor(theme: AppTheme | null): Painter {
  const themes = headScriptValue('AppThemes');
  if (!theme || !themes) return IDENTITY;
  const recolor = themes.createRecolor(theme);
  let painter = painters.get(recolor);
  if (!painter) {
    painter = createPainter(recolor);
    painters.set(recolor, painter);
  }
  return painter;
}

/** The painter of the theme this window shows now, for code that writes colours outside a render. */
export function currentPainter(): Painter {
  return painterFor(headScriptValue('AppTheme')?.current() ?? null);
}
