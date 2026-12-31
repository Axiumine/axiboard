// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editors' colours: Dracula with the app's own look, the app theme's
// colours otherwise (the app theme, theme/app-theme.ts; the palette is
// app-themes.js's editorPalette). One compartment in every editor, which
// follows a change of theme at once. Their font is the app's Code Font
// (app-font.js), which they measure again when it changes.
import { EditorView, ViewPlugin } from '@codemirror/view';
import { Compartment } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { syntaxHighlighting, HighlightStyle } from '@codemirror/language';
import { dracula } from '@ddietr/codemirror-themes/theme/dracula';
import { tags, tagHighlighter } from '@lezer/highlight';
import type { Highlighter, Tag } from '@lezer/highlight';
import type { EditorPalette } from '../../../shared/src/app-themes';
import { present } from '../../common/present';

const THEME_EVENT = 'app-theme-changed';
const FONT_EVENT = 'app-font-changed';
// The editor and its list of suggestions: CodeMirror's own font, unless a Code Font is chosen.
const CODE_FONT = 'var(--mono-font, monospace)';

const appThemes = () => (typeof window !== 'undefined' ? window.AppThemes : null);

/** What every editor's colours come with: its font and size, its padding and a thin scroll bar. */
const frame = (scrollbar: string) => ({
  '&': { height: '100%', fontSize: '12.5px' },
  '.cm-content': { padding: '20px 8px' },
  '.cm-scroller': { fontFamily: CODE_FONT, scrollbarWidth: 'thin', scrollbarColor: `${scrollbar} transparent` },
  '.cm-tooltip.cm-tooltip-autocomplete > ul': { fontFamily: CODE_FONT },
});

// The app's own look.
const markdownExtras = HighlightStyle.define([{ tag: tags.monospace, color: '#8BE9FD' }]);
const defaultColours: Extension[] = [dracula, syntaxHighlighting(markdownExtras), EditorView.theme(frame('rgba(255,255,255,0.08)'), { dark: true })];

/** CodeMirror's theme and highlight style from an editor palette. */
function paletteColours(p: EditorPalette & typeof ACCENT_VARIABLES): Extension[] {
  const base = frame(`color-mix(in srgb, ${p.foreground} 18%, transparent)`);
  const theme = EditorView.theme(
    {
      ...base,
      '&': { ...base['&'], color: p.foreground, backgroundColor: p.background },
      '.cm-content': { ...base['.cm-content'], caretColor: p.cursor },
      '.cm-cursor, .cm-dropCursor': { borderLeftColor: p.cursor },
      '.cm-selectionBackground, .cm-content ::selection': { backgroundColor: p.selectionInactive },
      '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, &.cm-focused .cm-content ::selection': { backgroundColor: p.selection },
      '.cm-panels': { backgroundColor: p.widget.background, color: p.widget.foreground },
      '.cm-panels.cm-panels-top': { borderBottom: `1px solid ${p.widget.border}` },
      '.cm-panels.cm-panels-bottom': { borderTop: `1px solid ${p.widget.border}` },
      '.cm-searchMatch': { backgroundColor: p.searchMatch },
      '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: p.searchMatchSelected },
      '.cm-activeLine': { backgroundColor: p.lineHighlight },
      '.cm-selectionMatch': { backgroundColor: p.selectionMatch },
      '&.cm-focused .cm-matchingBracket, &.cm-focused .cm-nonmatchingBracket': { backgroundColor: p.matchingBracket, outline: 'none' },
      '.cm-gutters': { backgroundColor: p.gutterBackground, color: p.lineNumber, border: 'none' },
      '.cm-activeLineGutter': { backgroundColor: p.gutterBackground },
      '.cm-lineNumbers .cm-gutterElement': { color: p.lineNumber },
      '.cm-lineNumbers .cm-activeLineGutter': { color: p.lineNumberActive },
      '.cm-foldPlaceholder': { backgroundColor: 'transparent', border: 'none', color: p.foreground },
      '.cm-tooltip': { border: `1px solid ${p.widget.border}`, backgroundColor: p.widget.background, color: p.widget.foreground },
      '.cm-tooltip .cm-tooltip-arrow:before': { borderTopColor: 'transparent', borderBottomColor: 'transparent' },
      '.cm-tooltip .cm-tooltip-arrow:after': { borderTopColor: p.widget.foreground, borderBottomColor: p.widget.foreground },
      '.cm-tooltip-autocomplete': { '& > ul > li[aria-selected]': { background: p.selection, color: p.foreground } },
    },
    { dark: p.dark },
  );
  const style = HighlightStyle.define(p.rules.map((rule) => ({ tag: present(appThemes(), 'app themes').lezerTags<Tag>(rule.tags, tags), ...rule.style })));
  return [theme, syntaxHighlighting(style)];
}

// What the accent makes of a palette is drawn from app-theme.js's variables.
const ACCENT_VARIABLES = {
  searchMatch: 'var(--cm-search-match)',
  searchMatchSelected: 'var(--cm-search-match-selected)',
  markedLine: 'var(--cm-marked-line)',
  accent: 'var(--cm-accent)',
};

// One set of extensions per theme: each brings style sheets of its own, kept in the page.
const built = new Map<string, Extension[]>();

/** The colours the editors have now. */
function editorColours(): Extension[] {
  const own = typeof window !== 'undefined' && window.AppTheme ? window.AppTheme.editorPalette() : null;
  if (!own) return defaultColours;
  const palette = { ...own, ...ACCENT_VARIABLES };
  const key = JSON.stringify(palette);
  if (!built.has(key)) built.set(key, paletteColours(palette));
  return present(built.get(key), 'editor colours');
}

const coloursCompartment = new Compartment();

/** Every open editor follows the app theme and the Code Font. */
const themeSync = ViewPlugin.fromClass(
  class {
    declare follow?: () => void;
    declare measure?: () => void;
    constructor(view: EditorView) {
      if (typeof window === 'undefined') return;
      // A test's window may have no events.
      const page: Partial<Pick<Window, 'addEventListener'>> = window;
      if (!page.addEventListener) return;
      this.follow = () => view.dispatch({ effects: coloursCompartment.reconfigure(editorColours()) });
      // The characters have another size: CodeMirror measures it once, as the
      // first fonts load, so it is told to again.
      // (CodeMirror's own field: nothing public asks it to measure the characters again.)
      this.measure = () => {
        Reflect.set(Reflect.get(view, 'viewState'), 'mustMeasureContent', 'refresh');
        view.requestMeasure();
      };
      window.addEventListener(THEME_EVENT, this.follow);
      window.addEventListener(FONT_EVENT, this.measure);
    }
    destroy() {
      if (!this.follow) return;
      window.removeEventListener(THEME_EVENT, this.follow);
      window.removeEventListener(FONT_EVENT, present(this.measure, 'font listener'));
    }
  },
);

/** An editor's colours and their sync, for its list of extensions. */
function themeExtensions(): Extension[] {
  return [coloursCompartment.of(editorColours()), themeSync];
}

let tokenClasses: Highlighter | null = null;

/**
 * A highlighter naming each kind of code `sbt-<rule>`, for code drawn outside
 * an editor: app-theme.js colours those classes with an app theme, and without
 * one they mean nothing. Null where there are no app themes.
 */
function tokenClassHighlighter(): Highlighter | null {
  if (!tokenClasses && appThemes()) {
    const themes = present(appThemes(), 'app themes');
    tokenClasses = tagHighlighter(
      themes.codeRules().map((rule, i) => ({
        tag: themes.lezerTags<Tag>(rule.tags, tags),
        class: `sbt-${i}`,
      })),
    );
  }
  return tokenClasses;
}

export { themeExtensions, tokenClassHighlighter, THEME_EVENT };
