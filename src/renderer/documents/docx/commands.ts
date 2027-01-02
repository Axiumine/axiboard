// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the buttons of the toolbar do to the editor.
import { createStyleResolver } from '@stll/folio-core/prosemirror';
import { addColumnRight, addRowBelow, applyStyle, insertHyperlink, insertTable, removeHyperlink, setAlignment, setHyperlink, toggleBold, toggleBulletList, toggleItalic, toggleNumberedList, toggleUnderline } from '@stll/folio-core/prosemirror';
import { executeEditorCommand } from '@stll/folio-core/prosemirror/executeEditorCommand';
import type { ReviewView, Store } from './store';

type Command = Parameters<typeof executeEditorCommand>[1];

const viewOf = (store: Store) => store.editor?.getEditorRef()?.getView() ?? null;

function run(store: Store, command: Command): void {
  const view = viewOf(store);
  if (!view) return;
  view.focus();
  executeEditorCommand(view, command);
}

function style(store: Store, id: string): void {
  const styles = store.editor?.getDocument()?.package.styles;
  const resolved = styles && createStyleResolver(styles).resolveParagraphStyle(id);
  run(
    store,
    applyStyle(id, {
      ...(resolved?.paragraphFormatting && { paragraphFormatting: resolved.paragraphFormatting }),
      ...(resolved?.runFormatting && { runFormatting: resolved.runFormatting }),
    }),
  );
}

/** A link over the selected text, or the address itself where nothing is selected; no address takes the link away. */
export function link(store: Store, address: string): void {
  const view = viewOf(store);
  store.set({ linking: false });
  if (!view) return;
  if (!address) {
    store.changes.add('links');
    run(store, removeHyperlink);
  } else run(store, view.state.selection.empty ? insertHyperlink(address, address) : setHyperlink(address));
}

function history(store: Store, way: 'undo' | 'redo'): void {
  store.editor?.getEditorRef()?.[way]();
}

function zoom(store: Store, by: number): void {
  const next = Math.round((store.get().zoom + by) * 100) / 100;
  store.editor?.setZoom(next);
  store.set({ zoom: next });
}

const VALUED: Readonly<Record<string, (store: Store, value: string) => void>> = {
  style,
  review: (store, value) => store.set({ review: value as ReviewView }),
};

const COMMANDS: Readonly<Record<string, (store: Store) => void>> = {
  undo: (store) => history(store, 'undo'),
  redo: (store) => history(store, 'redo'),
  bold: (store) => run(store, toggleBold),
  italic: (store) => run(store, toggleItalic),
  underline: (store) => run(store, toggleUnderline),
  bullets: (store) => run(store, toggleBulletList),
  numbers: (store) => run(store, toggleNumberedList),
  'align-left': (store) => run(store, setAlignment('left')),
  'align-center': (store) => run(store, setAlignment('center')),
  'align-right': (store) => run(store, setAlignment('right')),
  'align-both': (store) => run(store, setAlignment('both')),
  link: (store) => store.set({ linking: !store.get().linking }),
  table: (store) => run(store, insertTable(3, 3)),
  row: (store) => run(store, addRowBelow),
  column: (store) => run(store, addColumnRight),
  comment: (store) => {
    store.editor?.openCommentComposer();
  },
  comments: (store) => store.editor?.setCommentsPanelOpen(!store.get().comments),
  'zoom-out': (store) => zoom(store, -0.1),
  'zoom-in': (store) => zoom(store, 0.1),
  find: (store) => store.editor?.openReplace(),
};

export function runCommand(store: Store, command: string): void {
  const at = command.indexOf(':');
  if (at < 0) COMMANDS[command]?.(store);
  else VALUED[command.slice(0, at)]?.(store, command.slice(at + 1));
}
