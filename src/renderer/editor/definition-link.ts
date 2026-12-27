// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// With Cmd (Ctrl on Windows and Linux) held, the name under the pointer looks
// like a link: a click goes to its definition (lsp-hook.ts).
import { StateEffect, StateField } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin } from '@codemirror/view';
import type { DecorationSet } from '@codemirror/view';
import { effectsOf } from './effects';
import { listenOnBothWindows } from '../views/sidebar/owner-document';
import { editorContext } from './prefs';

interface Range {
  from: number;
  to: number;
}

const isMac = (): boolean => /Mac|iPhone|iPad/.test(navigator.platform);
const setLink = StateEffect.define<Range | null>();
const linkMark = Decoration.mark({ class: 'cm-definition-link' });

const linkField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    for (const e of effectsOf(tr)) if (e.is(setLink)) return e.value ? Decoration.set([linkMark.range(e.value.from, e.value.to)]) : Decoration.none;
    return tr.docChanged ? Decoration.none : value;
  },
  provide: (field) => EditorView.decorations.from(field),
});

class LinkFollower {
  private at: { x: number; y: number } | null = null;
  private shown: Range | null = null;
  private readonly view: EditorView;
  private readonly stops: (() => void)[];

  constructor(view: EditorView) {
    this.view = view;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Control' || e.key === 'Meta') this.follow(e);
    };
    this.stops = [
      listenOnBothWindows('window', 'keydown', onKey),
      listenOnBothWindows('window', 'keyup', onKey),
      listenOnBothWindows('window', 'blur', () => {
        this.show(null);
      }),
    ];
  }

  moved(e: MouseEvent): void {
    this.at = { x: e.clientX, y: e.clientY };
    this.follow(e);
  }

  left(): void {
    this.at = null;
    this.show(null);
  }

  private follow(e: { metaKey: boolean; ctrlKey: boolean }): void {
    const held = isMac() ? e.metaKey : e.ctrlKey;
    const pos = held && this.at ? this.view.posAtCoords(this.at) : null;
    this.show(pos === null ? null : this.view.state.wordAt(pos));
  }

  private show(range: Range | null): void {
    if (range?.from === this.shown?.from && range?.to === this.shown?.to) return;
    this.shown = range && { from: range.from, to: range.to };
    this.view.dispatch({ effects: setLink.of(this.shown) });
  }

  update(update: { docChanged: boolean }): void {
    if (update.docChanged) this.shown = null;
  }

  destroy(): void {
    for (const stop of this.stops) stop();
  }
}

const linkFollower = ViewPlugin.fromClass(LinkFollower, {
  eventHandlers: {
    mousemove(e, view) {
      if (view.state.facet(editorContext).file) this.moved(e);
    },
    mouseleave() {
      this.left();
    },
  },
});

const linkTheme = EditorView.baseTheme({ '.cm-definition-link': { textDecoration: 'underline', cursor: 'pointer', color: 'var(--accent)' } });

const definitionLink: Extension = [linkField, linkFollower, linkTheme];

export { definitionLink };
