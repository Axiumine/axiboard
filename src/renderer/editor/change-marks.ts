// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The change marks beside the line numbers: a thin rounded bar on each line
// that is new (green) or edited (blue), and a short dash between two lines
// where lines were removed (red). They are measured from a base text the
// editor's host gives (setChangeBase): git's staged copy of the file, or the
// text as it was opened (viewer-panel.js). With no base there are no marks.
// Which line is what is in shared/src/change-marks.ts, which the editor of the
// phone app reads too.
import { StateEffect, StateField, Text } from '@codemirror/state';
import type { Extension, Transaction } from '@codemirror/state';
import { EditorView, GutterMarker, gutter } from '@codemirror/view';
import type { BlockInfo, ViewUpdate } from '@codemirror/view';
import { Chunk } from '@codemirror/merge';
import { effectsOf } from './effects';
import { present } from '../../common/present';
import { alignLines, barEnds, blockMark, chunkLines, lineMarks } from '../../../shared/src/change-marks';
import type { LineKind, LineMark } from '../../../shared/src/change-marks';

interface ChangeState {
  base: Text | null;
  text: string | null;
  chunks: readonly Chunk[];
  marks: Map<number, LineMark>;
}

const DIFF = { scanLimit: 500 };

const setChangeBase = StateEffect.define<string | null>();

const NO_MARKS: ChangeState = { base: null, text: null, chunks: [], marks: new Map() };

function compare(text: string, doc: Text): ChangeState {
  const base = Text.of(text.split(/\r\n?|\n/));
  const chunks = Chunk.build(base, doc, DIFF);
  return { base, text, chunks, marks: lineMarks(base, doc, chunks) };
}

const changeField = StateField.define<ChangeState>({
  create: () => NO_MARKS,
  update(value: ChangeState, tr: Transaction) {
    for (const effect of effectsOf(tr)) {
      if (!effect.is(setChangeBase)) continue;
      return typeof effect.value === 'string' ? compare(effect.value, tr.state.doc) : NO_MARKS;
    }
    if (!tr.docChanged || !value.base) return value;
    const chunks = Chunk.updateB(value.chunks, value.base, tr.state.doc, tr.changes, DIFF);
    return { ...value, chunks, marks: lineMarks(value.base, tr.state.doc, chunks) };
  },
});

// ── The gutter ──────────────────────────────────────────────────────

class ChangeMarker extends GutterMarker {
  /** `start` and `end`: the bar's rounded ends, where a run of lines of one kind begins and ends. */
  declare kind: LineKind | null;
  declare start: boolean;
  declare end: boolean;
  declare deletedAbove: boolean;
  declare deletedBelow: boolean;

  constructor({
    kind = null,
    start = false,
    end = false,
    deletedAbove = false,
    deletedBelow = false,
  }: Partial<{
    kind: LineKind | null;
    start: boolean;
    end: boolean;
    deletedAbove: boolean;
    deletedBelow: boolean;
  }> = {}) {
    super();
    Object.assign(this, { kind, start, end, deletedAbove, deletedBelow });
  }

  override eq(other: ChangeMarker): boolean {
    return this.kind === other.kind && this.start === other.start && this.end === other.end && this.deletedAbove === other.deletedAbove && this.deletedBelow === other.deletedBelow;
  }

  override toDOM(): HTMLElement {
    const wrap = document.createElement('span');
    const add = (className: string): void => {
      const el = document.createElement('div');
      el.className = className;
      wrap.appendChild(el);
    };
    if (this.kind) {
      add(`cm-change-bar cm-change-${this.kind}${this.start ? ' cm-change-start' : ''}${this.end ? ' cm-change-end' : ''}`);
    }
    if (this.deletedAbove) add('cm-change-deleted cm-change-deleted-above');
    if (this.deletedBelow) add('cm-change-deleted cm-change-deleted-below');
    return wrap;
  }
}

/** The marker of the lines `first` to `last` (more than one for a folded block), or null. */
function markerFor(marks: Map<number, LineMark>, first: number, last: number): ChangeMarker | null {
  const block = blockMark(marks, first, last);
  if (!block.kind && !block.deletedAbove && !block.deletedBelow) return null;
  return new ChangeMarker({ ...block, ...barEnds(marks, first, last, block) });
}

const changeGutterTheme = EditorView.theme({
  '.cm-changeGutter': { width: '8px' },
  '.cm-changeGutter .cm-gutterElement': { position: 'relative', padding: 0 },
  '.cm-change-bar, .cm-change-deleted': {
    position: 'absolute',
    left: '2px',
    width: '4px',
  },
  '.cm-change-bar': { top: 0, bottom: 0 },
  '.cm-change-bar.cm-change-start': { top: '1px', borderTopLeftRadius: '2px', borderTopRightRadius: '2px' },
  '.cm-change-bar.cm-change-end': { bottom: '1px', borderBottomLeftRadius: '2px', borderBottomRightRadius: '2px' },
  '.cm-change-added': { backgroundColor: 'var(--cm-change-added, #50fa7b)' },
  '.cm-change-changed': { backgroundColor: 'var(--cm-change-changed, #8be9fd)' },
  // A short dash across the boundary between the two lines.
  '.cm-change-deleted': {
    height: '8px',
    borderRadius: '2px',
    backgroundColor: 'var(--cm-change-deleted, #ff5555)',
    zIndex: 1,
  },
  '.cm-change-deleted-above': { top: '-4px' },
  '.cm-change-deleted-below': { bottom: '-4px' },
});

/** The change marks' gutter. It marks nothing until it is given a base (setEditorChangeBase). */
function changeMarks(): Extension[] {
  return [
    changeField,
    gutter({
      class: 'cm-changeGutter',
      lineMarker(view: EditorView, block: BlockInfo) {
        const { marks } = view.state.field(changeField);
        if (!marks.size) return null;
        const { doc } = view.state;
        return markerFor(marks, doc.lineAt(block.from).number, doc.lineAt(block.to).number);
      },
      lineMarkerChange: (update: ViewUpdate) => update.startState.field(changeField) !== update.state.field(changeField),
    }),
    changeGutterTheme,
  ];
}

/** Mark the editor's changes from `text`; null takes the marks away. */
function setEditorChangeBase(view: EditorView | null | undefined, text: string | null | undefined): void {
  const current = view?.state.field(changeField, false);
  if (!current) return;
  const next = typeof text === 'string' ? text : null;
  if (current.text !== next) present(view, 'view').dispatch({ effects: setChangeBase.of(next) });
}

export { changeMarks, setEditorChangeBase, changeField, setChangeBase, alignLines, markerFor, chunkLines };
