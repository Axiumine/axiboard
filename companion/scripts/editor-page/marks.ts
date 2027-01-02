// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The marks beside the line numbers, as the desktop's (src/renderer/editor/change-marks.ts): a bar on a line that is new or
// edited, and a dash where lines were removed. Which line is what is in the shared change-marks.ts.
import { Chunk } from '@codemirror/merge';
import { StateEffect, StateField, type Extension, type Text } from '@codemirror/state';
import { EditorView, GutterMarker, gutter } from '@codemirror/view';

import { barEnds, blockMark, lineMarks, type LineMark } from '@axiboard/shared/change-marks';
import { held } from './held';

interface Marked {
  base: Text | null;
  chunks: readonly Chunk[];
  marks: Map<number, LineMark>;
}

const DIFF = { scanLimit: 500 };
const NONE: Marked = { base: null, chunks: [], marks: new Map() };
const setBase = StateEffect.define<string | null>();

function compare(text: string | null, doc: Text): Marked {
  if (text === null) return NONE;
  const base = held(text);
  const chunks = Chunk.build(base, doc, DIFF);
  return { base, chunks, marks: lineMarks(base, doc, chunks) };
}

const field = StateField.define<Marked>({
  create: () => NONE,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setBase)) return compare(effect.value, tr.state.doc);
    if (!tr.docChanged || !value.base) return value;
    const chunks = Chunk.updateB(value.chunks, value.base, tr.state.doc, tr.changes, DIFF);
    return { base: value.base, chunks, marks: lineMarks(value.base, tr.state.doc, chunks) };
  },
});

class Marker extends GutterMarker {
  constructor(private readonly names: string) {
    super();
  }
  eq(other: Marker) {
    return this.names === other.names;
  }
  toDOM() {
    const wrap = document.createElement('span');
    for (const name of this.names.split(',')) wrap.appendChild(document.createElement('div')).className = name;
    return wrap;
  }
}

/** What is drawn beside the lines `first` to `last` (several for a folded block), as the class names of its parts; '' for nothing. */
export function partsOf(marks: Map<number, LineMark>, first: number, last: number): string {
  const block = blockMark(marks, first, last);
  const { start, end } = barEnds(marks, first, last, block);
  const bar = block.kind && ['cm-change-bar', `cm-change-${block.kind}`, start && 'cm-change-start', end && 'cm-change-end'].filter(Boolean).join(' ');
  return [bar, block.deletedAbove && 'cm-change-deleted cm-change-deleted-above', block.deletedBelow && 'cm-change-deleted cm-change-deleted-below'].filter(Boolean).join(',');
}

const look = EditorView.theme({
  '.cm-changeGutter': { width: '6px' },
  '.cm-changeGutter .cm-gutterElement': { position: 'relative', padding: '0', minWidth: '0' },
  '.cm-change-bar, .cm-change-deleted': { position: 'absolute', left: '1px', width: '3px' },
  '.cm-change-bar': { top: '0', bottom: '0' },
  '.cm-change-bar.cm-change-start': { top: '1px', borderTopLeftRadius: '2px', borderTopRightRadius: '2px' },
  '.cm-change-bar.cm-change-end': { bottom: '1px', borderBottomLeftRadius: '2px', borderBottomRightRadius: '2px' },
  '.cm-change-added': { backgroundColor: '#50fa7b' },
  '.cm-change-changed': { backgroundColor: '#8be9fd' },
  '.cm-change-deleted': { height: '8px', borderRadius: '2px', backgroundColor: '#ff5555', zIndex: '1' },
  '.cm-change-deleted-above': { top: '-4px' },
  '.cm-change-deleted-below': { bottom: '-4px' },
});

/** The gutter of the marks, measured from `base` from the start; with none it takes no room. */
export function changeMarks(base: string | null): Extension {
  return [
    field.init((state) => compare(base, state.doc)),
    gutter({
      class: 'cm-changeGutter',
      lineMarker(view, block) {
        const { marks } = view.state.field(field);
        const { doc } = view.state;
        const parts = marks.size ? partsOf(marks, doc.lineAt(block.from).number, doc.lineAt(block.to).number) : '';
        return parts ? new Marker(parts) : null;
      },
      lineMarkerChange: (update) => update.startState.field(field) !== update.state.field(field),
    }),
    look,
  ];
}

/** The marks measured from another text, or from none. */
export function markFrom(view: EditorView, text: string | null): void {
  view.dispatch({ effects: setBase.of(text) });
}
