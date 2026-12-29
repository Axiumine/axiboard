// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The find bar's state and what its keys do in the textarea.
import type { TextareaRenderable } from '@opentui/core';
import { useState, type RefObject } from 'react';
import type { SearchOptions } from '@axiboard/shared/text-search';
import { findCount, findInText, replaceMatches, stepMatch, type Found } from './editor-find';

export interface Find {
  readonly options: SearchOptions;
  readonly replace: string;
  readonly count: string;
  readonly set: (options: Partial<SearchOptions>) => void;
  readonly setReplace: (text: string) => void;
  readonly step: (direction: 1 | -1) => void;
  readonly replaceOne: () => void;
  readonly replaceAll: () => void;
}

/** The selection as positions in the text: the textarea counts columns of the screen. */
function selectionOf(area: TextareaRenderable): { from: number; to: number } {
  const cells = area.getSelection() ?? { start: area.cursorOffset, end: area.cursorOffset };
  return { from: area.editBuffer.cellOffsetToStringIndex(cells.start), to: area.editBuffer.cellOffsetToStringIndex(cells.end) };
}

function select(area: TextareaRenderable, match: { from: number; to: number }): void {
  const start = area.editBuffer.stringIndexToCellOffset(match.from);
  const end = area.editBuffer.stringIndexToCellOffset(match.to);
  area.cursorOffset = end;
  area.setSelection(start, end);
}

/** Replacing is one edit of the whole text, so that one undo takes it back. */
function write(area: TextareaRenderable, text: string): void {
  if (text !== area.plainText) area.replaceText(text);
}

type Query = Pick<Find, 'options' | 'replace'> & { readonly setAt: (at: number) => void };

function stepIn(area: TextareaRenderable, { options, setAt }: Query, direction: 1 | -1): void {
  const found = findInText(area.plainText, options);
  const index = stepMatch(found, selectionOf(area), direction);
  const match = found.matches[index];
  setAt(index);
  if (match) select(area, match);
}

function replaceIn(area: TextareaRenderable, query: Query, which: 'one' | 'all'): void {
  const { options, replace, setAt } = query;
  const text = area.plainText;
  const now = findInText(text, options).matches;
  const chosen = selectionOf(area);
  const matches = which === 'all' ? now : now.filter((match) => match.from === chosen.from && match.to === chosen.to);
  // Nothing selected yet: the first Replace goes to a match, the next one replaces it.
  if (!matches.length) {
    stepIn(area, query, 1);
    return;
  }
  write(area, replaceMatches(text, options, { replace, matches }));
  setAt(-1);
}

export function useFind(area: RefObject<TextareaRenderable | null>): Find {
  const [options, setOptions] = useState<SearchOptions>({ query: '' });
  const [replace, setReplace] = useState('');
  const [at, setAt] = useState(-1);
  const found: Found = findInText(String(area.current?.plainText), options);
  const query: Query = { options, replace, setAt };
  const step = (direction: 1 | -1): void => {
    if (area.current) stepIn(area.current, query, direction);
  };
  const apply = (which: 'one' | 'all'): void => {
    if (area.current) replaceIn(area.current, query, which);
  };
  return {
    options,
    replace,
    count: options.query ? findCount(found, at) : '',
    set: (change) => {
      setOptions((was) => ({ ...was, ...change }));
      setAt(-1);
    },
    setReplace,
    step,
    replaceOne: () => apply('one'),
    replaceAll: () => apply('all'),
  };
}
