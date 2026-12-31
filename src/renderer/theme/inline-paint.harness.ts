// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The harness of inline-paint.equiv.test.tsx: the theme runtime of
// theme-boot.js on the test's window (window.AppTheme with every theme), the
// elements whose colours scripts set (the INLINE list the observer of
// app-theme.ts painted until R23), and what a theme gives them: each
// element's style, as the page's style declaration serializes it (so a
// colour written as #rrggbb by React and as rgb() by a recolour compare
// equal), and its fill and stroke.
import * as AppThemeData from '../../../shared/src/app-theme-data';
import * as AppThemes from '../../../shared/src/app-themes';
import palette from './palette.generated.json';
import { installAccent } from './accent';
import { maybe } from '../../common/maybe';
import { generatedManifest, installAppTheme } from './app-theme';
import { installFont } from './font';
import type { ThemeWindow } from './types';
import { must } from '../../../testing/must';

/** The elements whose colours scripts set (the INLINE observer's selector until R23). */
export const INLINE = ['.session-pin', '.pane-pin', '.proj-mark', '.pane-tag', '.pane-sec', '.tcard-name', '.ws-trow-dot', '.jsonl-tool-bullet', '.pm-dot', '.pm-slice', '.pr-label', '.fp-toolbar-btn', '[style*="--repo-color"]', '[style*="--kn-risk"]', '.gg-graph-svg [fill]', '.gg-graph-svg [stroke]'].join(', ');

/** Every theme: '' for the app's own look, then the 41 of app-themes. */
export const THEMES: string[] = ['', ...AppThemes.listAppThemes().map((t) => t.id)];

let installed = false;

/** The theme runtime on this window, as theme-boot.js sets it in every page. */
export function installThemeRuntime(): ThemeWindow {
  const win = window as ThemeWindow;
  if (installed) return win;
  installed = true;
  win.localStorage.removeItem('axiboard.appTheme');
  win.AppThemeData = { ...AppThemeData };
  win.AppThemes = { ...AppThemes };
  installAccent(win);
  installAppTheme(win, generatedManifest(palette.variables));
  installFont(win);
  return win;
}

/** One element's colours: where it is, its style (serialized by the page), its fill and stroke. */
export function inlineColors(container: ParentNode): string[] {
  return Array.from(container.querySelectorAll<HTMLElement | SVGElement>(INLINE)).map((el) => {
    const classes = el.getAttribute('class') ? `.${must(el.getAttribute('class')).trim().split(/\s+/).join('.')}` : '';
    const where = `${el.tagName.toLowerCase()}${classes}`;
    // An element of a document that gives it no style object (jsdom, for some) says its attribute.
    const style = maybe(el.style);
    const parts = [where, `style=${style ? style.cssText : (el.getAttribute('style') ?? '')}`];
    for (const name of ['fill', 'stroke']) if (el.hasAttribute(name)) parts.push(`${name}=${el.getAttribute(name)}`);
    return parts.join(' | ');
  });
}
