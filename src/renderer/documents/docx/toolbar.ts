// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The toolbar the app draws for the Word page: only what the editor writes back into the file.
import type { DocumentToolbarItem } from '../../../../shared/src/document-protocol';
import type { WordState } from './store';

type Item = Omit<DocumentToolbarItem, 'group'>;

const REVIEWS = [
  { value: 'all-markup', label: 'All changes' },
  { value: 'final', label: 'Final' },
  { value: 'original', label: 'Original' },
];

function historyItems({ history }: WordState): Item[] {
  return [
    { id: 'undo', title: 'Undo', icon: 'undo', disabled: !history.undo },
    { id: 'redo', title: 'Redo', icon: 'redo', disabled: !history.redo },
  ];
}

function textItems({ selection, styles }: WordState): Item[] {
  const format = selection?.textFormatting;
  return [
    { id: 'style', title: 'Style', options: styles, value: selection?.styleId ?? styles[0]?.value ?? '' },
    { id: 'bold', title: 'Bold', icon: 'bold', pressed: !!format?.bold },
    { id: 'italic', title: 'Italic', icon: 'italic', pressed: !!format?.italic },
    { id: 'underline', title: 'Underline', icon: 'underline', pressed: !!format?.underline },
  ];
}

const ALIGNMENTS = [
  ['left', 'Align left', 'alignLeft'],
  ['center', 'Center', 'alignCenter'],
  ['right', 'Align right', 'alignRight'],
  ['both', 'Justify', 'alignJustify'],
] as const;

function paragraphItems({ selection }: WordState): Item[] {
  const list = selection?.listState.type;
  const alignment = selection?.paragraphFormatting.alignment ?? 'left';
  return [{ id: 'bullets', title: 'Bulleted list', icon: 'bullets', pressed: list === 'bullet' }, { id: 'numbers', title: 'Numbered list', icon: 'numbers', pressed: list === 'numbered' }, ...ALIGNMENTS.map(([value, title, icon]) => ({ id: `align-${value}`, title, icon, pressed: alignment === value }))];
}

function insertItems({ inTable, linking }: WordState): Item[] {
  return [
    { id: 'link', title: 'Link', icon: 'link', pressed: linking },
    { id: 'table', title: 'Insert a table', icon: 'table' },
    ...(inTable
      ? [
          { id: 'row', title: 'Add a row below', icon: 'rowAdd' },
          { id: 'column', title: 'Add a column to the right', icon: 'columnAdd' },
        ]
      : []),
  ];
}

function viewItems({ selection, review, comments, zoom }: WordState): Item[] {
  return [
    { id: 'comment', title: 'Comment the selected text', icon: 'comment', text: 'Comment', disabled: !selection?.hasSelection },
    { id: 'comments', title: 'Comments', icon: 'comments', pressed: comments },
    { id: 'review', title: 'How changes are shown', options: REVIEWS, value: review },
    { id: 'zoom-out', title: 'Zoom out', icon: 'zoomOut', disabled: zoom <= 0.5 },
    { id: 'zoom-in', title: 'Zoom in', icon: 'zoomIn', disabled: zoom >= 2 },
    { id: 'find', title: 'Find and replace', icon: 'search' },
  ];
}

export function toolbarOf(state: WordState): DocumentToolbarItem[] {
  if (!state.ready) return [];
  // The original and the final view are only read.
  const writing = state.review === 'all-markup';
  const groups = [historyItems(state), textItems(state), paragraphItems(state), insertItems(state)].map((items) => (writing ? items : items.map((item) => ({ ...item, disabled: true }))));
  return [...groups, viewItems(state)].flatMap((items, group) => items.map((item) => ({ ...item, group })));
}
