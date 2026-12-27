// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editors' colours: the app's own look, an app theme's palette, the follow of a change of theme or Code Font,
// and the highlighter that names code drawn outside an editor.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import * as AppThemes from '../../../shared/src/app-themes';
import type { AppThemeApi } from '../theme/types';
import { partly } from '../../../testing/stand-in';

type ThemeModule = typeof import('./theme');
/** The page's window, kept for the tests that stub the global one away. */
const page = window;

let theme: ThemeModule;
let views: EditorView[] = [];

/** Use an app theme, by its id (null: the app's own look). */
function useTheme(id: string | null) {
  page.AppThemes = AppThemes;
  page.AppTheme = partly<AppThemeApi>({ editorPalette: () => AppThemes.editorPalette(AppThemes.getAppTheme(id)) });
}

function open(extensions = theme.themeExtensions()): EditorView {
  const view = new EditorView({ state: EditorState.create({ doc: 'let x = 1', extensions }), parent: document.body });
  views.push(view);
  return view;
}

/** Every style rule the editors mounted in the page, from every test so far (a mounted sheet stays in the page). */
const css = () => [...document.head.querySelectorAll('style')].map((style) => style.textContent).join('\n');

/** The rules that `run` adds to the page. */
function addedBy(run: () => void): string {
  const known = new Set(css().split('}'));
  run();
  return css()
    .split('}')
    .filter((rule) => !known.has(rule))
    .join('}\n');
}

beforeEach(async () => {
  vi.resetModules();
  theme = await import('./theme');
});
afterEach(() => {
  for (const view of views) view.destroy();
  views = [];
  delete page.AppTheme;
  delete page.AppThemes;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('editor colours', () => {
  test("the app's own look is Dracula with the app's frame and a thin pale scroll bar", () => {
    let view: EditorView | undefined;
    const added = addedBy(() => {
      view = open();
    });
    expect(`${added}${css()}`).toContain('rgba(255,255,255,0.08) transparent');
    expect(view?.dom.classList.contains('cm-editor')).toBe(true);
  });

  test('an app theme brings its palette: background, caret and scroll bar from its colours', () => {
    useTheme('light-modern');
    const palette = AppThemes.editorPalette(AppThemes.getAppTheme('light-modern'));
    if (!palette) throw new Error('light-modern has a palette');
    const sheet = addedBy(() => {
      open();
    });
    expect(sheet).toContain(`background-color: ${palette.background}`);
    expect(sheet).toContain(`color-mix(in srgb, ${palette.foreground} 18%, transparent)`);
    expect(sheet).toContain(palette.widget.border);
    expect(sheet).not.toContain('rgba(255,255,255,0.08) transparent');
  });

  test('the same palette is built once: a second editor adds no style sheet', () => {
    useTheme('dark-plus');
    open();
    expect(
      addedBy(() => {
        open();
      }),
    ).toBe('');
  });

  test("the default theme (no palette) keeps the app's own look", () => {
    useTheme(null);
    open();
    expect(css()).toContain('rgba(255,255,255,0.08) transparent');
  });

  test("without a window (a worker) the colours are the app's own", () => {
    vi.stubGlobal('window', undefined);
    const extensions = theme.themeExtensions();
    expect(extensions).toHaveLength(2);
    vi.unstubAllGlobals();
    open(extensions);
    expect(css()).toContain('rgba(255,255,255,0.08) transparent');
  });
});

describe('following the theme and the Code Font', () => {
  test('an app-theme-changed event restyles every open editor with the new palette', () => {
    useTheme('dark-plus');
    const view = open();
    const other = AppThemes.editorPalette(AppThemes.getAppTheme('light-modern'));
    if (!other) throw new Error('light-modern has a palette');
    const before = view.dom.className;
    useTheme('light-modern');
    const added = addedBy(() => {
      window.dispatchEvent(new Event(theme.THEME_EVENT));
    });
    expect(added).toContain(`background-color: ${other.background}`);
    expect(view.dom.className).not.toBe(before);
    expect(view.state.doc.toString()).toBe('let x = 1');
  });

  test('an app-font-changed event makes the editor measure its characters again', () => {
    const view = open();
    const measure = vi.spyOn(view, 'requestMeasure');
    window.dispatchEvent(new Event('app-font-changed'));
    expect(measure).toHaveBeenCalledTimes(1);
    const viewState: unknown = Reflect.get(view, 'viewState');
    expect(viewState).toHaveProperty('mustMeasureContent', 'refresh');
  });

  test('a destroyed editor no longer listens', () => {
    const view = open();
    const dispatch = vi.spyOn(view, 'dispatch');
    const measure = vi.spyOn(view, 'requestMeasure');
    view.destroy();
    window.dispatchEvent(new Event(theme.THEME_EVENT));
    window.dispatchEvent(new Event('app-font-changed'));
    expect(dispatch).not.toHaveBeenCalled();
    expect(measure).not.toHaveBeenCalled();
  });

  test('a window without events gives the editor nothing to follow, and nothing to undo', () => {
    const extensions = theme.themeExtensions();
    vi.stubGlobal('window', {});
    const view = open(extensions);
    const dispatch = vi.spyOn(view, 'dispatch');
    view.destroy();
    expect(dispatch).not.toHaveBeenCalled();
  });
});

describe('tokenClassHighlighter', () => {
  test('is null where there are no app themes', () => {
    expect(theme.tokenClassHighlighter()).toBeNull();
  });

  test('is null without a window at all', () => {
    vi.stubGlobal('window', undefined);
    expect(theme.tokenClassHighlighter()).toBeNull();
  });

  test('names each kind of code sbt-<rule>, and is made once', () => {
    page.AppThemes = AppThemes;
    const highlighter = theme.tokenClassHighlighter();
    if (!highlighter) throw new Error('app themes are there');
    expect(theme.tokenClassHighlighter()).toBe(highlighter);
    const classes = highlighter.style([tags.keyword]);
    expect(classes).toMatch(/^sbt-\d+$/);
    const comment = highlighter.style([tags.comment]);
    expect(comment).toMatch(/^sbt-\d+$/);
    expect(comment).not.toBe(classes);
  });
});
