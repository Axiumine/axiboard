// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The toolbar the app draws for this page, and what its buttons do.
import type { DocumentToolbarItem } from '../../../../shared/src/document-protocol';
import { deletePage, extractPage, highlight, movePage, rotatePage } from './edits';
import type { PdfState, Store, Tool } from './state';

export const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

type Item = Omit<DocumentToolbarItem, 'group'>;

function markItems({ tool, rights }: PdfState): Item[] {
  const mark = (id: Tool, title: string, icon: string, text: string): Item => ({ id, title, icon, text, pressed: tool === id, disabled: !rights.annotate });
  return [mark('highlight', 'Highlight text', 'highlighter', 'Highlight'), mark('text', 'Add text', 'text', 'Add text'), mark('draw', 'Draw', 'pen', 'Draw'), mark('comment', 'Comment', 'comment', 'Comment')];
}

function pageItems({ current, pages, rights }: PdfState): Item[] {
  const can = rights.assemble;
  return [
    { id: 'rotate', title: 'Rotate page', icon: 'rotate', disabled: !can },
    { id: 'up', title: 'Move page up', icon: 'up', disabled: !can || current === 0 },
    { id: 'down', title: 'Move page down', icon: 'down', disabled: !can || current >= pages.length - 1 },
    { id: 'delete', title: 'Delete page', icon: 'trash', disabled: !can || pages.length < 2 },
    { id: 'extract', title: 'Save this page as a new file', icon: 'extract', disabled: !can },
    { id: 'merge', title: 'Add the pages of another PDF at the end', icon: 'merge', disabled: !can },
  ];
}

function viewItems({ zoom, comments, thumbnails, find }: PdfState): Item[] {
  return [
    { id: 'zoom-out', title: 'Zoom out', icon: 'zoomOut', disabled: zoom <= (ZOOMS[0] ?? zoom) },
    { id: 'zoom-in', title: 'Zoom in', icon: 'zoomIn', disabled: zoom >= (ZOOMS.at(-1) ?? zoom) },
    { id: 'find', title: 'Search', icon: 'search', pressed: !!find },
    { id: 'thumbnails', title: 'Page thumbnails', icon: 'pages', pressed: thumbnails },
    { id: 'comments', title: 'Comments', icon: 'comments', text: 'Comments', pressed: comments },
  ];
}

export function toolbarOf(state: PdfState): DocumentToolbarItem[] {
  if (state.status !== 'ready') return [];
  return [markItems(state), pageItems(state), viewItems(state)].flatMap((items, group) => items.map((item) => ({ ...item, group })));
}

const zoomBy = (store: Store, step: 1 | -1): void => {
  const { zoom } = store.get();
  const next = step > 0 ? ZOOMS.find((value) => value > zoom) : ZOOMS.findLast((value) => value < zoom);
  store.set({ zoom: next ?? zoom });
};

/** A tool is taken or put down. With text already selected, Highlight and Comment act on it. */
function pickTool(store: Store, tool: Tool): void {
  const { selection, tool: held } = store.get();
  if (selection && (tool === 'highlight' || tool === 'comment')) {
    void highlight(store, selection).then((made) => store.set({ selection: null, ...(tool === 'comment' && { comments: true, writing: made }) }));
    return;
  }
  store.set({ tool: held === tool ? 'select' : tool, selection: null, ...(tool === 'comment' && { comments: true }) });
}

const COMMANDS: Readonly<Record<string, (store: Store, name: string) => unknown>> = {
  highlight: (store) => pickTool(store, 'highlight'),
  text: (store) => pickTool(store, 'text'),
  draw: (store) => pickTool(store, 'draw'),
  comment: (store) => pickTool(store, 'comment'),
  rotate: rotatePage,
  up: (store) => movePage(store, -1),
  down: (store) => movePage(store, 1),
  delete: deletePage,
  extract: extractPage,
  merge: () => document.getElementById('merge')?.click(),
  'zoom-out': (store) => zoomBy(store, -1),
  'zoom-in': (store) => zoomBy(store, 1),
  find: (store) => store.set({ find: store.get().find ? null : { query: '', matches: [], at: 0 } }),
  thumbnails: (store) => store.set({ thumbnails: !store.get().thumbnails }),
  comments: (store) => store.set({ comments: !store.get().comments }),
};

export function runCommand(store: Store, id: string, name: string): void {
  void COMMANDS[id]?.(store, name);
}
