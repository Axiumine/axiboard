// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Beside the line that declares a function, a class or a type: how many symbols
// use it and how many implement it, from the code graph (Node Knowledge). A
// click lists them. Asked when a file is shown, saved, or its graph changes; a
// file that is not in the graph shows nothing. "Usages" in the editor's menu
// and in Settings › Editor turns them off.
import { StateEffect, StateField } from '@codemirror/state';
import type { EditorState, Extension } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType } from '@codemirror/view';
import type { DecorationSet } from '@codemirror/view';
import type { UsageCountsAnswer } from '../../common/ipc/types';
import { indexOfWord } from '../../common/whole-word';
import { optionalApi } from '../state/optional-api';
import { effectsOf } from './effects';
import { editorContext, onPrefChange, readPref } from './prefs';
import type { Relation } from './go-to';

type SymbolCounts = NonNullable<UsageCountsAnswer['symbols']>[number];
type GoTo = (view: EditorView, relation: Relation) => unknown;

/** What a hint says, of which symbol, and what a click lists. */
interface Hint {
  text: string;
  name: string;
  relation: Relation;
}

const setHints = StateEffect.define<SymbolCounts[]>();

class HintWidget extends WidgetType {
  private readonly hint: Hint;
  private readonly goTo: GoTo;

  constructor(hint: Hint, goTo: GoTo) {
    super();
    this.hint = hint;
    this.goTo = goTo;
  }

  override eq(other: HintWidget): boolean {
    return other.hint.text === this.hint.text && other.hint.name === this.hint.name;
  }

  override toDOM(view: EditorView): HTMLElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cm-usage-hint';
    button.textContent = this.hint.text;
    button.tabIndex = -1;
    button.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    button.addEventListener('click', () => {
      const line = view.state.doc.lineAt(view.posAtDOM(button));
      view.dispatch({ selection: { anchor: line.from + Math.max(0, indexOfWord(line.text, this.hint.name)) } });
      this.goTo(view, this.hint.relation);
    });
    return button;
  }
}

/** The hints of the symbols still declared on the line the graph says. */
function hintSet(state: EditorState, symbols: SymbolCounts[], goTo: GoTo): DecorationSet {
  const ranges = symbols.flatMap(({ name, line, users, implementers }) => {
    if (line > state.doc.lines) return [];
    const { text, to } = state.doc.line(line);
    if (indexOfWord(text, name) < 0) return [];
    const hints: Hint[] = [];
    if (users) hints.push({ text: `used by ${users}`, name, relation: 'usages' });
    if (implementers) hints.push({ text: `implemented by ${implementers}`, name, relation: 'implementations' });
    return hints.map((hint, i) => Decoration.widget({ widget: new HintWidget(hint, goTo), side: i + 1 }).range(to));
  });
  return Decoration.set(ranges, true);
}

/** The file whose symbols get hints: not in a small box or a diff. */
function hintedFile(state: EditorState): string | null {
  const { file, compact, merge } = state.facet(editorContext);
  return file && !compact && !merge ? file : null;
}

class HintLoader {
  private asked = 0;
  private readonly stops: (() => void)[];
  private readonly view: EditorView;

  constructor(view: EditorView) {
    this.view = view;
    this.stops = [
      onPrefChange((name) => {
        if (name === 'usageHints') void this.load();
      }),
      optionalApi()?.onKnowledgeChanged?.(() => {
        void this.load();
      }) ?? (() => {}),
    ];
    queueMicrotask(() => {
      void this.load();
    });
  }

  async load(): Promise<void> {
    const file = hintedFile(this.view.state);
    const ask = optionalApi()?.editorUsageCounts;
    if (!file || !ask || this.asked < 0) return;
    const turn = ++this.asked;
    const answer = readPref('usageHints') ? await ask(file).catch(() => null) : null;
    if (turn !== this.asked) return; // asked again meanwhile, or the editor went
    this.view.dispatch({ effects: setHints.of(answer?.symbols ?? []) });
  }

  destroy(): void {
    this.asked = -1;
    for (const stop of this.stops) stop();
  }
}

const hintTheme = EditorView.baseTheme({
  '.cm-usage-hint': { marginLeft: '1.5em', padding: 0, border: 'none', background: 'none', font: 'inherit', fontSize: '0.85em', opacity: 0.5, color: 'inherit', cursor: 'pointer' },
  '.cm-usage-hint:hover': { opacity: 1, textDecoration: 'underline' },
});

/** The hints of an editor; `goTo` lists what one counts. */
function usageHints(goTo: GoTo): Extension {
  const field = StateField.define<DecorationSet>({
    create: () => Decoration.none,
    update(value, tr) {
      for (const e of effectsOf(tr)) if (e.is(setHints)) return hintSet(tr.state, e.value, goTo);
      return value.map(tr.changes);
    },
    provide: (f) => EditorView.decorations.from(f),
  });
  return [field, ViewPlugin.fromClass(HintLoader), hintTheme];
}

export { usageHints };
