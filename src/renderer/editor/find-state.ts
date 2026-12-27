// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The find bar's query in an editor's state (find.ts): its matches, their marks in the text and on the scrollbar.
import { EditorView, ViewPlugin, Decoration, type ViewUpdate, type DecorationSet } from '@codemirror/view';
import { StateField, StateEffect } from '@codemirror/state';
import { findAllMatches as findMatches, firstMatchAfter } from '../../../shared/src/text-search';
import { effectsOf } from './effects';
import { present } from '../../common/present';
import type { SearchQuery, SearchResult } from './find-types';

export const setSearchQuery = StateEffect.define<SearchQuery | null>(); // { regex, scope } | null

export const searchState = StateField.define<SearchResult | null>({
  create() {
    return null;
  },
  update(value, tr) {
    let query: SearchQuery | null = value ? { regex: value.regex, scope: value.scope } : null;
    let set = false;
    for (const e of effectsOf(tr))
      if (e.is(setSearchQuery)) {
        query = e.value;
        set = true;
      }
    if (!query) return null;
    if (!set && !tr.docChanged) return value;
    // The scope follows the edits, a replaced match inside it included.
    const scope = !set && query.scope ? query.scope.map((r) => ({ from: tr.changes.mapPos(r.from, -1), to: tr.changes.mapPos(r.to, 1) })).filter((r) => r.to > r.from) : query.scope || null;
    return { regex: query.regex, scope, matches: findMatches(tr.state.doc.toString(), query.regex, scope) };
  },
});

const matchMark = Decoration.mark({ class: 'cm-find-match' });
const activeMark = Decoration.mark({ class: 'cm-find-match cm-find-match-active' });
const scopeMark = Decoration.mark({ class: 'cm-find-scope' });

export const searchHighlighter = ViewPlugin.fromClass(
  class {
    declare decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = this.build(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.selectionSet || update.viewportChanged || update.state.field(searchState) !== update.startState.field(searchState)) {
        this.decorations = this.build(update.view);
      }
    }
    build(view: EditorView): DecorationSet {
      const search = view.state.field(searchState);
      if (!search) return Decoration.none;
      const sel = view.state.selection.main;
      const marks = (search.scope || []).map((r) => scopeMark.range(r.from, r.to));
      for (const { from, to } of view.visibleRanges) {
        for (let i = firstMatchAfter(search.matches, from); i < search.matches.length && present(search.matches[i], 'match').from <= to; i++) {
          const m = present(search.matches[i], 'match');
          marks.push((m.from === sel.from && m.to === sel.to ? activeMark : matchMark).range(m.from, m.to));
        }
      }
      return Decoration.set(marks, true);
    }
  },
  { decorations: (v) => v.decorations },
);

/** The matches as marks on the scrollbar, as VS Code's overview ruler. */
export const matchRuler = ViewPlugin.fromClass(
  class {
    declare view: EditorView;
    declare dom: HTMLDivElement;
    constructor(view: EditorView) {
      this.view = view;
      this.dom = document.createElement('div');
      this.dom.className = 'cm-find-ruler';
      this.dom.setAttribute('aria-hidden', 'true');
      this.dom.style.display = 'none';
      view.dom.appendChild(this.dom);
      this.schedule();
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.geometryChanged || update.selectionSet || update.state.field(searchState) !== update.startState.field(searchState)) this.schedule();
    }
    schedule() {
      this.view.requestMeasure({ key: this, read: (view) => this.measure(view), write: (rows) => this.draw(rows) });
    }
    measure(view: EditorView) {
      const search = view.state.field(searchState);
      if (!search || !search.matches.length) return null;
      const scroller = view.scrollDOM;
      const height = scroller.clientHeight;
      const total = Math.max(scroller.scrollHeight, 1);
      const padding = (view as Partial<EditorView>).documentPadding?.top ?? 0;
      const sel = view.state.selection.main;
      const rows = new Map<number, boolean>(); // pixel row → whether the current match is on it
      for (const m of search.matches) {
        const y = Math.min(height - 2, Math.floor(((view.lineBlockAt(m.from).top + padding) / total) * height));
        rows.set(y, rows.get(y) || (m.from === sel.from && m.to === sel.to));
      }
      // On the scrollbar, which has the minimap at its right when there is one.
      const right = view.dom.clientWidth - scroller.offsetLeft - scroller.offsetWidth;
      return { top: scroller.offsetTop, right, height, rows };
    }
    draw(measured: { top: number; right: number; height: number; rows: Map<number, boolean> } | null) {
      if (!measured) {
        this.dom.style.display = 'none';
        this.dom.replaceChildren();
        return;
      }
      this.dom.style.display = '';
      this.dom.style.top = `${measured.top}px`;
      this.dom.style.right = `${measured.right}px`;
      this.dom.style.height = `${measured.height}px`;
      const marks: HTMLDivElement[] = [];
      for (const [y, active] of measured.rows) {
        const mark = document.createElement('div');
        mark.className = active ? 'cm-find-ruler-mark active' : 'cm-find-ruler-mark';
        mark.style.top = `${y}px`;
        marks.push(mark);
      }
      this.dom.replaceChildren(...marks);
    }
    destroy() {
      this.dom.remove();
    }
  },
);

export const searchTheme = EditorView.theme({
  '.cm-find-match': { backgroundColor: 'var(--cm-search-match, #515C6A)', borderRadius: '2px' },
  '.cm-find-match-active': { backgroundColor: 'var(--cm-search-match-selected, #EAA549)', color: 'var(--cm-find-active-foreground, #171717)', borderRadius: '2px' },
  '.cm-find-scope': { backgroundColor: 'var(--cm-selection-inactive, rgba(98, 114, 164, 0.22))' },
});
