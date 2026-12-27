// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a theme's mapping and palettes start from (part of app-themes.ts): its base colours and its accent.
import { BLACK, WHITE, clamp, legible, mix, mixLab, over, parseColor, ratio, readable, themeColor, toHex, toLab, toLch, withAlpha } from './app-themes-color';
import type { AppTheme, Base, Lab, Rgba } from './app-themes-types';

// The default accent (accent.js).
const DEFAULT_ACCENT = '#8088ff';
// Below this chroma a colour is one of the app's tinted greys.
const NEUTRAL_CHROMA = 0.05;

/** Whether a theme is a light one. The default theme (null) is dark. */
function isLight(theme: AppTheme | null): boolean {
  return !!theme && (theme.type === 'light' || theme.type === 'hcLight');
}

const isHighContrast = (theme: AppTheme): boolean => theme.type === 'hcDark' || theme.type === 'hcLight';

// ── A theme's base colours ─────────────────────────────────────────

const bases = new Map<string, Base>(); // id → what the mapping and the palettes start from, made once

type Anchor = [number, Rgba];

/** The backgrounds' anchors: [lightness in today's palette, the theme's colour], in order. */
function surfaceAnchors({ light, bg, surface1, surface2, text }: Pick<Base, 'light' | 'bg' | 'surface1' | 'surface2' | 'text'>): [Anchor, ...Anchor[]] {
  return [
    [0, light ? bg : mix(bg, BLACK, 0.35)],
    [0.165, light ? bg : mix(bg, BLACK, 0.12)],
    [0.181, bg], //        #111118, the window
    [0.212, surface1], //  #18181f, the side bar
    [0.245, surface2], //  #1e1e2e, raised
    [0.34, mix(bg, text, 0.2)], //  solid borders
    [0.415, mix(bg, text, 0.3)],
  ];
}

function textAnchors({ hc, bg, text, backs }: Pick<Base, 'hc' | 'bg' | 'text' | 'backs'>): Anchor[] {
  const anchors: Anchor[] = [];
  const most = Math.min(...backs.map((back) => ratio(text, back)));
  let least = 0;
  // The text steps, each with the least contrast it keeps on both surfaces.
  const steps: [number, number, number][] = [
    [0.458, 0.4, hc ? 4.5 : 2.3], //  #55556a, faint
    [0.532, 0.52, hc ? 5.5 : 3.1], // #6a6a80, dim
    [0.59, 0.6, hc ? 6 : 3.5], //     #7a7a90, dim
    [0.66, 0.7, hc ? 7 : 4], //       #9090a8, muted
    [0.765, 0.83, hc ? 7 : 4.5], //   #b0b0c4, secondary
  ];
  for (const [L, t, min] of steps) {
    // The step takes the share of the text's contrast it has in the app (the same on light themes
    // as on dark ones, which equal steps of lightness would not give), never less than its least.
    const start = readable((u) => mix(bg, text, u), [bg], ratio(text, bg) ** t);
    least = Math.min(Math.max(least, min), most);
    anchors.push([L, readable((u) => (u === 0 ? start : mix(start, text, u)), backs, least)]);
  }
  return anchors;
}

/** The window's background and the two steps above it: the side bar's and the raised surfaces'. */
function surfacesOf(bg: Rgba, fg: Rgba, hc: boolean): { surface1: Rgba; surface2: Rgba; backs: Rgba[] } {
  const surface1 = hc ? bg : mix(bg, fg, 0.035);
  const surface2 = mix(bg, fg, hc ? 0.06 : 0.08);
  return { surface1, surface2, backs: [bg, surface2] };
}

function baseOf(theme: AppTheme): Base {
  let base: Base | undefined = bases.get(theme.id);
  if (base) return base;
  const light = isLight(theme);
  const hc = isHighContrast(theme);
  const bg = withAlpha(themeColor(theme.colors['editor.background']), 1);
  const fg = over(themeColor(theme.colors['editor.foreground']), bg);
  const end = light ? BLACK : WHITE;
  const { surface1, surface2, backs } = surfacesOf(bg, fg, hc);
  const text = readable((t) => (t === 0 ? fg : mix(fg, end, t)), backs, hc ? 7 : 4.6);
  const strong = mix(text, end, 0.6);
  // App lightness → theme colour, in order.
  const anchors: [Anchor, ...Anchor[]] = [...surfaceAnchors({ light, bg, surface1, surface2, text }), ...textAnchors({ hc, bg, text, backs }), [0.865, text], [1, strong]];
  const contrastBorder = hc ? parseColor(theme.colors.contrastBorder || theme.colors.focusBorder) : null;
  const inLab = ([L, color]: Anchor): [number, Lab] => [L, toLab(color)];
  const [darkest, ...lighter] = anchors;
  base = {
    light,
    hc,
    bg,
    fg,
    end,
    surface1,
    surface2,
    backs,
    text,
    strong,
    contrastBorder,
    anchors: [inLab(darkest), ...lighter.map(inLab)],
  };
  bases.set(theme.id, base);
  return base;
}

/** The theme's grey for a grey of the app of lightness L. */
function neutral(base: Base, L: number): Lab {
  // The two anchors around L: the last two when it is lighter than all.
  const [first, ...rest] = base.anchors;
  let from = first;
  let to = first;
  for (const next of rest) {
    from = to;
    to = next;
    if (to[0] >= L) break;
  }
  return mixLab(from[1], to[1], clamp((L - from[0]) / (to[0] - from[0]), 0, 1));
}

// ── Accent ─────────────────────────────────────────────────────────

const accents = new Map<string, string>(); // id → the theme's accent

/** The theme's own accent: its badge, active tab, focus or button colour that is a colour, else its function or keyword colour. */
function accentOf(theme: AppTheme | null): string {
  if (!theme) return DEFAULT_ACCENT;
  let accent = accents.get(theme.id);
  if (accent) return accent;
  const base = baseOf(theme);
  const candidates = [...['activityBarBadge.background', 'tab.activeBorderTop', 'tab.activeBorder', 'focusBorder', 'button.background'].map((key) => theme.colors[key]), theme.syntax.function, theme.syntax.keyword]
    .map(parseColor)
    .filter((c): c is Rgba => c !== null)
    .map((c) => over(c, base.bg));
  // No grey, and nothing that all but vanishes on the background; else the keyword colour.
  const found = candidates.find((c) => toLch(c).C >= NEUTRAL_CHROMA && ratio(c, base.bg) >= 1.5) || over(themeColor(theme.syntax.keyword), base.bg);
  accent = toHex(legible(found, [base.bg], 3, base.light));
  accents.set(theme.id, accent);
  return accent;
}

export { DEFAULT_ACCENT, NEUTRAL_CHROMA, isLight, baseOf, neutral, accentOf };
