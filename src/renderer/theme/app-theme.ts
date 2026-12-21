// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// app-theme — the app theme (Settings > Application > App Theme) in this
// window: the whole app follows a Visual Studio Code theme (app-themes in
// shared). theme-boot.js runs it in every page's head, so that a
// window is first painted in the theme, from the copy of the choice kept in
// localStorage. The setting itself is `appTheme` in the global settings:
// AppTheme.sync() brings the copy in line with it, and the other windows
// follow through the `storage` event.
//
// The default theme, 'axiboard', changes nothing: nothing is added to the
// page. With another theme:
//  - the app's style sheets draw their colours from variables (palette.css
//    gives the app's own, scripts/css-vars): one <style data-app-theme-vars>
//    gives them the theme's, under :root[data-app-theme], which wins over
//    palette.css's :root;
//  - the regions Visual Studio Code paints on their own take their colours as
//    variables in the same rule (--vs-*, --cm-*, --code-*), which
//    app-theme.css and the editor's modules draw from;
//  - the colours views set on single elements (stars, marks, repository
//    colours, the Git graph...) are painted by the views themselves
//    (theme/paint.ts, react.tsx usePainter), since R23; paint(node) still
//    gives content built off the page (INLINE) the colours it will have on it.
// Terminals and editors take their palettes from here, and redraw at
// 'app-theme-changed'.
import type { AppTheme, EditorPalette, RegionColors, Slot } from '../../../shared/src/app-themes';
import type { AppThemeApi, ThemeWindow } from './types';
import { present } from '../../common/present';

const KEY = 'axiboard.appTheme';
// The elements whose colours scripts set: stars, project and track marks,
// repository colours, tool bullets, charts, the Git graph, risk levels
// (theme/paint.ts INLINE_COLORED, the same list).
const INLINE = [
  '.session-pin', '.pane-pin', '.proj-mark', '.pane-tag', '.pane-sec', '.tcard-name', '.ws-trow-dot', '.jsonl-tool-bullet',
  '.pm-dot', '.pm-slice', '.pr-label', '.fp-toolbar-btn', '[style*="--repo-color"]', '[style*="--kn-risk"]',
  '.gg-graph-svg [fill]', '.gg-graph-svg [stroke]',
].join(', ');
const ATTRIBUTES = ['style', 'fill', 'stroke'];

type Kept = Record<string, { original: string; written: string }>;
type Variables = Record<string, string>;

const kebab = (name: string) => name.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`);

/** `object`'s colours as variables named after their keys, under `prefix`. */
function variables(prefix: string, object: object, out: Variables): Variables {
  for (const [key, value] of Object.entries<unknown>({ ...object })) {
    const name = `${prefix}-${kebab(key)}`;
    if (typeof value === 'string') out[name] = value;
    else if (value && typeof value === 'object' && !Array.isArray(value)) variables(name, value, out);
  }
  return out;
}

/** A comment or a text is not painted: an element, by its node type (a frame's nodes are of other classes). */
const isElement = (node: Node): node is Element => node.nodeType === 1;

/**
 * The generated manifest (scripts/css-vars), each variable with its slot: the slots are Slots by construction, which
 * the types of an imported JSON cannot say.
 */
export function generatedManifest(variables: object): Record<string, Slot>;
export function generatedManifest(variables: object): object {
  return variables;
}

/**
 * Set window.AppTheme and show the stored theme. `manifest` is each
 * variable of the converted sheets with its slot (palette.generated.json).
 */
export function installAppTheme(win: ThemeWindow, manifest: Record<string, Slot>): AppThemeApi {
  const document = win.document;
  const Themes = present(win.AppThemes, 'AppThemes');
  const root = document.documentElement;

  let theme: AppTheme | null = null;
  let painted = ''; // the theme the page is drawn with; '' for the app's own look
  let recolor = Themes.createRecolor(null);
  const originals = new WeakMap<Element, Kept>(); // element → { attribute: { original, written } }
  const frames = new Map<HTMLIFrameElement, string>(); // a preview's frame → the style sheet of its page
  let themeStyle: HTMLStyleElement | null = null; // the variables and the code colours

  const stored = (): string | null => { try { return win.localStorage.getItem(KEY); } catch { return null; } };

  function remember(id: unknown): void {
    try {
      if (Themes.getAppTheme(id)) win.localStorage.setItem(KEY, String(id));
      else win.localStorage.removeItem(KEY);
    } catch { /* as before */ }
  }

  // ── The variables ──────────────────────────────────────────────────

  /** The style sheet of the theme's variables (the sheets', then its own) and of the code highlighted outside the editors. */
  function themeCss(current: AppTheme, palette: EditorPalette, regions: RegionColors): string {
    const { tokens, rules, ...editor } = palette;
    const vars = variables('--cm', editor, variables('--vs', regions, {}));
    for (const [kind, style] of Object.entries(tokens)) vars[`--code-${kind}`] = String(style.color);
    const alpha = (color: string, share: number) => `color-mix(in srgb, ${color} ${share}%, transparent)`;
    // The pages' headers: the title bar's colour, unless muted text would fade on it
    // (Dark+'s grey, Quiet Light's purple); then the editor tabs', then the page's.
    const readable = (background: string) => Themes.contrastRatio(regions.mutedForeground, background) >= 3.5;
    Object.assign(vars, {
      '--vs-header-background': [regions.titlebar.background, regions.tabs.bar].find(readable) || regions.background,
      // The editor's parts that draw their own colours (src/renderer/editor/*.ts).
      '--cm-minimap-bg': palette.background,
      '--cm-sticky-bg': palette.background,
      '--cm-hover': regions.hover.background,
      '--cm-find-active-foreground': palette.foreground,
      '--cm-minimap-selection': palette.selection,
      '--cm-minimap-slider': alpha(palette.foreground, 12),
      '--cm-minimap-slider-active': alpha(palette.foreground, 22),
      '--cm-minimap-added': recolor.color('#50fa7b'),
      '--cm-minimap-changed': recolor.color('#8be9fd'),
      '--cm-minimap-deleted': recolor.color('#ff5555'),
      '--cm-minimap-warning': recolor.color('#f1fa8c'),
      // The marks of the changed lines, in the gutter (editor/change-marks.ts).
      '--cm-change-added': recolor.color('#50fa7b'),
      '--cm-change-changed': recolor.color('#8be9fd'),
      '--cm-change-deleted': recolor.color('#ff5555'),
    });
    const declarations = (style: object) => Object.entries<unknown>({ ...style }).map(([k, v]) => `${kebab(k)}: ${String(v)};`).join(' ');
    const code = rules.map((rule, i) => `:root[data-app-theme] .sbt-${i} { ${declarations(rule.style)} }`);
    const sheets = Themes.themeVariables(current, manifest);
    const own = Object.entries(vars).map(([k, v]) => `  ${k}: ${v};`).join('\n');
    return [`:root[data-app-theme] {\n${sheets ? `${sheets}\n` : ''}${own}\n}`, ...code].join('\n');
  }

  // ── Colours set by scripts ─────────────────────────────────────────

  /** An element's colours in the theme's terms, from the ones the app gave it (content built off the page, paint()). */
  function paintElement(element: Element): void {
    let kept = originals.get(element);
    for (const name of ATTRIBUTES) {
      const now = element.getAttribute(name);
      if (now === null) continue;
      const before = kept && kept[name];
      // What is there is the app's, unless it is what was written here.
      const original = before && before.written === now ? before.original : now;
      const next = name === 'style' ? recolor.text(original) : recolor.color(original, name);
      if (!kept) originals.set(element, kept = {});
      kept[name] = { original, written: next };
      if (next !== now) element.setAttribute(name, next);
    }
  }

  function paintTree(node: Node): void {
    if (!isElement(node)) return;
    if (node.matches(INLINE)) paintElement(node);
    if (node.firstElementChild) node.querySelectorAll(INLINE).forEach(paintElement);
  }

  // ── Frames ─────────────────────────────────────────────────────────

  // A sandboxed preview (the PowerPoint one) cannot read the app's choice: it
  // is sent the theme's values of the sheets' variables ('' for the app's
  // own), which its page sets over palette.css. `name` is its page's sheet.
  function paintFrame(frame: HTMLIFrameElement, _name: string): void {
    const vars = theme ? Themes.themeVariables(theme, manifest) : '';
    // The sandbox has an opaque origin, so postMessage needs '*'; it carries colours alone.
    frame.contentWindow?.postMessage({ type: 'axiboard-theme', vars }, '*');
  }

  // ── Showing a theme ────────────────────────────────────────────────

  function show(id: unknown): void {
    const next = Themes.getAppTheme(id);
    const key = next ? next.id : '';
    if (key === painted) return;
    theme = next;
    painted = key;
    recolor = Themes.createRecolor(theme);
    if (theme) {
      const palette = Themes.editorPalette(theme);
      const regions = Themes.regionColors(theme);
      root.dataset.appTheme = theme.id;
      root.dataset.appThemeType = theme.type;
      // The browser's own controls and scroll bars.
      root.style.colorScheme = Themes.isLight(theme) ? 'light' : 'dark';
      if (!themeStyle) themeStyle = document.createElement('style');
      themeStyle.dataset.appThemeVars = theme.id;
      themeStyle.textContent = themeCss(theme, palette, regions);
      if (!themeStyle.isConnected) document.head.appendChild(themeStyle);
      // The bars coloured against the theme: text on them takes their own foreground (app-theme.css).
      root.dataset.appThemeBands = Object.entries({ activity: regions.activityBar, status: regions.statusBar })
        .filter(([, band]) => Themes.contrastRatio(band.background, regions.background) > 2.5)
        .map(([name]) => name).join(' ');
    } else {
      themeStyle?.remove();
      delete root.dataset.appTheme;
      delete root.dataset.appThemeType;
      delete root.dataset.appThemeBands;
      root.style.removeProperty('color-scheme');
    }
    win.AccentColor?.refresh();
    for (const [frame, name] of frames) {
      if (frame.isConnected) paintFrame(frame, name);
      else frames.delete(frame);
    }
    try { win.dispatchEvent(new win.CustomEvent('app-theme-changed', { detail: theme ? theme.id : Themes.DEFAULT_THEME_ID })); } catch (err) { console.warn('[app-theme]', err); }
  }

  show(stored());
  win.addEventListener('storage', (e) => { if (e.key === KEY) show(e.newValue); });
  const api: AppThemeApi = {
    /** The theme this window shows; null for the default one. */
    current: () => theme,
    /** Show a theme here and in every other window (the caller saves the setting). */
    apply(id) { show(id); remember(id); },
    /** At start and when the setting changes elsewhere: the saved setting wins over the copy. */
    sync(globalSettings) { this.apply(globalSettings && globalSettings.appTheme); },
    /** A colour of the app in the theme's terms (unchanged with the default one). */
    color: (value, property) => recolor.color(value, property),
    /** Give content built off the page the colours it will have on it, to compare the two. */
    paint(node) { if (theme) paintTree(node); },
    /** The xterm theme of the app theme; null with the default one. */
    terminalPalette: () => Themes.terminalPalette(theme),
    /** The editors' colours; null with the default theme. */
    editorPalette: () => Themes.editorPalette(theme),
    /** Give a sandboxed preview frame, showing the page of the sheet `name`, the theme, now and at each change. */
    frame(frame, name) {
      // Closed previews are forgotten here too: a theme may never change.
      for (const old of frames.keys()) if (!old.isConnected) frames.delete(old);
      frames.set(frame, name);
      paintFrame(frame, name);
    },
  };
  win.AppTheme = api;
  // The accent painted before there was a theme to take the accent from.
  win.AccentColor?.refresh();
  return api;
}
