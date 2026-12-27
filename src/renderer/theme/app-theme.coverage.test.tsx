// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The app theme of a window: the colours scripts set on single elements (paint), the sandboxed preview frames, the copy of the
// choice kept in localStorage, and the readability fallback of the pages' headers.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import * as AppThemes from '../../../shared/src/app-themes';
import { need } from '../../../testing/need-value';
import palette from './palette.generated.json';
import { generatedManifest, installAppTheme } from './app-theme';
import type { AccentColorApi, AppThemeApi, AppThemesApi, ThemeWindow } from './types';
import { partly } from '../../../testing/stand-in';
import { fieldsOf } from '../../common/unknown-values';

const win = window as ThemeWindow;
const manifest = generatedManifest(palette.variables);
const THEME = 'dark-modern';
const KEY = 'axiboard.appTheme';

/** The theme runtime of this window over `themes` (the real ones, with what a test changes). */
function install(themes: Partial<AppThemesApi> = {}): AppThemeApi {
  win.AppThemes = { ...AppThemes, ...themes };
  return installAppTheme(win, manifest);
}

beforeEach(() => {
  win.localStorage.clear();
});
afterEach(() => {
  need(win.AppTheme, 'AppTheme').apply(null);
  delete win.AppTheme;
  delete win.AppThemes;
  delete win.AccentColor;
  win.localStorage.clear();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('painting what scripts built', () => {
  /** A container of one element with colours set by a script, as the INLINE list names it. */
  function mark(style: string): { container: HTMLElement; mark: HTMLElement } {
    const container = document.createElement('div');
    const element = document.createElement('span');
    element.className = 'proj-mark';
    element.setAttribute('style', style);
    element.textContent = 'm';
    container.appendChild(element);
    return { container, mark: element };
  }

  test("does nothing under the app's own look", () => {
    const api = install();
    const { container, mark: element } = mark('color: #e94560');
    api.paint(container);
    expect(element.getAttribute('style')).toBe('color: #e94560');
    api.paint(document.createTextNode('text'));
  });

  test("gives a mark inside a tree, and a mark that is the node itself, the theme's colours", () => {
    const api = install();
    api.apply(THEME);
    const recolor = AppThemes.createRecolor(AppThemes.getAppTheme(THEME));
    const { container, mark: element } = mark('color: #e94560');
    const expected = recolor.text('color: #e94560');
    expect(expected).not.toBe('color: #e94560');
    api.paint(container);
    expect(element.getAttribute('style')).toBe(expected);
    const text = document.createTextNode('text');
    api.paint(text);
    expect(text.nodeValue).toBe('text');
    const alone = mark('color: #8be9fd').mark;
    api.paint(alone);
    expect(alone.getAttribute('style')).toBe(recolor.text('color: #8be9fd'));
  });

  test("paints again from what the app gave it, not from what was written here, and takes a new value as the app's", () => {
    const api = install();
    api.apply(THEME);
    const { mark: element } = mark('color: #e94560');
    api.paint(element);
    const written = need(element.getAttribute('style'), 'style');
    api.paint(element);
    expect(element.getAttribute('style')).toBe(written);
    element.setAttribute('style', 'color: #ff5555');
    api.paint(element);
    expect(element.getAttribute('style')).toBe(AppThemes.createRecolor(AppThemes.getAppTheme(THEME)).text('color: #ff5555'));
  });

  test('recolours the fill and stroke of the Git graph, and leaves other nodes and unmarked elements alone', () => {
    const api = install();
    api.apply(THEME);
    const holder = document.createElement('div');
    holder.innerHTML = '<div class="gg-graph-svg"><svg><circle fill="#e94560" stroke="#ff5555"></circle></svg></div><p>plain</p>';
    api.paint(holder);
    const circle = need(holder.querySelector('circle'), 'circle');
    const recolor = AppThemes.createRecolor(AppThemes.getAppTheme(THEME));
    expect(circle.getAttribute('fill')).toBe(recolor.color('#e94560', 'fill'));
    expect(circle.getAttribute('stroke')).toBe(recolor.color('#ff5555', 'stroke'));
    expect(need(holder.querySelector('p'), 'p').outerHTML).toBe('<p>plain</p>');
    // An element with no attribute that is painted is skipped, one with no children is painted by itself.
    const bare = document.createElement('span');
    bare.className = 'proj-mark';
    api.paint(bare);
    expect(bare.getAttribute('style')).toBeNull();
  });

  test("a colour given to the app's own look and read back in the theme's terms", () => {
    const api = install();
    expect(api.color('#e94560', 'color')).toBe('#e94560');
    api.apply(THEME);
    expect(api.color('#e94560', 'color')).toBe(AppThemes.createRecolor(AppThemes.getAppTheme(THEME)).color('#e94560', 'color'));
  });
});

describe('the frames', () => {
  function frameOf(connected: boolean): { frame: HTMLIFrameElement; posted: unknown[] } {
    const frame = document.createElement('iframe');
    if (connected) document.body.appendChild(frame);
    const posted: unknown[] = [];
    if (frame.contentWindow)
      vi.spyOn(frame.contentWindow, 'postMessage').mockImplementation((message: unknown) => {
        posted.push(message);
      });
    return { frame, posted };
  }

  test("a preview frame gets the theme's variables now and at each change, and none under the app's own look", () => {
    const api = install();
    const { frame, posted } = frameOf(true);
    api.frame(frame, 'pptx');
    expect(posted).toEqual([{ type: 'axiboard-theme', vars: '' }]);
    api.apply(THEME);
    const theme = need(AppThemes.getAppTheme(THEME), 'theme');
    expect(posted.at(-1)).toEqual({ type: 'axiboard-theme', vars: AppThemes.themeVariables(theme, manifest) });
    expect(String(fieldsOf(posted.at(-1)).vars).length).toBeGreaterThan(0);
    api.apply(null);
    expect(posted.at(-1)).toEqual({ type: 'axiboard-theme', vars: '' });
  });

  test('a frame that was closed is forgotten at the next change, and one never shown posts nothing', () => {
    const api = install();
    const open = frameOf(true);
    const closed = frameOf(true);
    api.frame(open.frame, 'a');
    api.frame(closed.frame, 'b');
    closed.frame.remove();
    closed.posted.length = 0;
    api.apply(THEME);
    expect(closed.posted).toEqual([]);
    expect(open.posted.length).toBeGreaterThan(1);
    const detached = frameOf(false);
    expect(() => api.frame(detached.frame, 'c')).not.toThrow();
  });

  test('registering a frame forgets the ones closed before it', () => {
    const api = install();
    const first = frameOf(true);
    const second = frameOf(true);
    api.frame(first.frame, 'a');
    first.frame.remove();
    api.frame(second.frame, 'b');
    first.posted.length = 0;
    api.apply(THEME);
    expect(first.posted).toEqual([]);
  });
});

describe('the choice kept in this window', () => {
  test('sync takes the saved setting, and none means the default theme', () => {
    const api = install();
    api.sync({ appTheme: THEME });
    expect(api.current()?.id).toBe(THEME);
    expect(win.localStorage.getItem(KEY)).toBe(THEME);
    api.sync(null);
    expect(api.current()).toBeNull();
    expect(win.localStorage.getItem(KEY)).toBeNull();
    api.sync({});
    expect(api.current()).toBeNull();
  });

  test('an id nobody knows is the default theme and drops the copy', () => {
    const api = install();
    api.apply(THEME);
    api.apply('no-such-theme');
    expect(api.current()).toBeNull();
    expect(win.localStorage.getItem(KEY)).toBeNull();
  });

  test('the palettes follow the theme and are none for the default one', () => {
    const api = install();
    expect(api.terminalPalette()).toBeNull();
    expect(api.editorPalette()).toBeNull();
    api.apply(THEME);
    expect(api.terminalPalette()).toEqual(AppThemes.terminalPalette(AppThemes.getAppTheme(THEME)));
    expect(api.editorPalette()).toEqual(AppThemes.editorPalette(AppThemes.getAppTheme(THEME)));
  });

  test("a window shows the copy of the choice at start, and follows another window's change", () => {
    win.localStorage.setItem(KEY, THEME);
    const api = install();
    expect(api.current()?.id).toBe(THEME);
    win.dispatchEvent(new StorageEvent('storage', { key: 'other', newValue: 'x' }));
    expect(api.current()?.id).toBe(THEME);
    win.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: null }));
    expect(api.current()).toBeNull();
  });

  test('a localStorage that throws is taken as no copy', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    const api = install();
    expect(api.current()).toBeNull();
    expect(() => api.apply(THEME)).not.toThrow();
    expect(api.current()?.id).toBe(THEME);
  });

  test('a listener of app-theme-changed that throws is reported, not thrown', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const api = install();
    vi.spyOn(win, 'dispatchEvent').mockImplementation(() => {
      throw new Error('closed window');
    });
    expect(() => api.apply(THEME)).not.toThrow();
    expect(warn).toHaveBeenCalledWith('[app-theme]', expect.any(Error));
  });
});

describe('the variables of a theme', () => {
  const styleOf = () => need(document.querySelector('style[data-app-theme-vars]'), 'theme style').textContent;

  test("the page's header takes the first of the title bar and the tabs bar on which muted text reads", () => {
    const api = install();
    api.apply(THEME);
    const regions = AppThemes.regionColors(need(AppThemes.getAppTheme(THEME), 'theme'));
    const wanted = [regions.titlebar.background, regions.tabs.bar].find((background) => AppThemes.contrastRatio(regions.mutedForeground, background) >= 3.5) ?? regions.background;
    expect(styleOf()).toContain(`--vs-header-background: ${wanted};`);
  });

  test("when muted text reads on neither, the header takes the page's own background", () => {
    const api = install({ contrastRatio: () => 1 });
    api.apply(THEME);
    const regions = AppThemes.regionColors(need(AppThemes.getAppTheme(THEME), 'theme'));
    expect(styleOf()).toContain(`--vs-header-background: ${regions.background};`);
    expect(document.documentElement.dataset.appThemeBands).toBe('');
  });

  test('the bars that stand out from the page are named, so their text takes their own foreground', () => {
    const api = install({ contrastRatio: () => 10 });
    api.apply(THEME);
    expect(document.documentElement.dataset.appThemeBands).toBe('activity status');
  });

  test('a theme with no sheet variables has only its own in the rule', () => {
    const api = install({ themeVariables: () => '' });
    api.apply(THEME);
    expect(styleOf().startsWith(':root[data-app-theme] {\n  --vs-')).toBe(true);
  });

  test('the style sheet is kept and updated from one theme to another, and removed for the default one', () => {
    const api = install();
    api.apply(THEME);
    const style = need(document.querySelector<HTMLStyleElement>('style[data-app-theme-vars]'), 'theme style');
    api.apply('light-modern');
    expect(document.querySelectorAll('style[data-app-theme-vars]')).toHaveLength(1);
    expect(style.dataset.appThemeVars).toBe('light-modern');
    expect(document.documentElement.style.colorScheme).toBe('light');
    api.apply(null);
    expect(document.querySelector('style[data-app-theme-vars]')).toBeNull();
    expect(document.documentElement.dataset.appTheme).toBeUndefined();
  });

  test('showing the theme that is already shown does nothing', () => {
    const api = install();
    api.apply(THEME);
    const listener = vi.fn();
    win.addEventListener('app-theme-changed', listener);
    api.apply(THEME);
    expect(listener).not.toHaveBeenCalled();
    win.removeEventListener('app-theme-changed', listener);
  });

  test('the accent is refreshed when there is one, once at install and at each change', () => {
    const refresh = vi.fn(() => '#000000');
    win.AccentColor = partly<AccentColorApi>({ refresh });
    const api = install();
    expect(refresh).toHaveBeenCalledTimes(1);
    api.apply(THEME);
    expect(refresh).toHaveBeenCalledTimes(2);
  });
});
