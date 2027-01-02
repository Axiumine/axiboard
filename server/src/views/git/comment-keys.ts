// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys, the mouse and the menu of a diff that takes comments.
import { spanOf } from '@axiboard/shared/diff-comment-anchor';
import type { ParsedDiff } from '@axiboard/shared/git-diff-model';
import { useRef } from 'react';
import type { Choice, KeyBinding } from '../../ui/contract';
import { useKeys, useShell } from '../../ui/hooks';
import { commentLabel, hunkBeside, lineBeside, spanAt, type CommentRow } from './comment-model';
import type { RowMouse } from './comment-rows';
import type { CommentState } from './comment-state';

/** Where the pane goes from here. */
export interface CommentWays {
  /** To the diff. */
  readonly onBack: () => void;
  /** To the list of files. */
  readonly onList: () => void;
  /** To the list of the comments. */
  readonly onComments: () => void;
}

/** On lines a new comment, on a comment its field. */
function open(state: CommentState, parsed: ParsedDiff, row: CommentRow): void {
  if (row.kind === 'card') state.edit(row.comment);
  if (row.kind !== 'line') return;
  // Lines picked before the diff was read again may be of two hunks now.
  const span = spanAt(parsed, row, state.cursor.range);
  if (span) state.start(span.first, span.last);
  else state.cursor.changed();
}

function choicesOf(state: CommentState, parsed: ParsedDiff, row: CommentRow): Choice[] {
  if (row.kind === 'card')
    return [
      { id: 'open', title: 'Edit' },
      { id: 'remove', title: 'Remove' },
    ];
  const span = row.kind === 'line' ? spanAt(parsed, row, state.cursor.range) : null;
  return span ? [{ id: 'open', title: commentLabel(span) }] : [];
}

/** The menu of a row, as the desktop's right click on a line. */
function useMenu(state: CommentState, parsed: ParsedDiff): (row: CommentRow) => Promise<void> {
  const { dialogs } = useShell();
  return async (row) => {
    const choices = choicesOf(state, parsed, row);
    if (!choices.length) return;
    const id = await dialogs.pick({ title: 'Lines', choices });
    if (id === 'open') open(state, parsed, row);
    else if (id === 'remove' && row.kind === 'card') state.remove(row.comment);
  };
}

/** Shift and an arrow pick the lines on the way, in one hunk. */
function extend(state: CommentState, by: 1 | -1): void {
  const { row, rows, cursor } = state;
  if (row?.kind !== 'line') return;
  const to = lineBeside(rows, row.key, by);
  if (!to) return;
  cursor.setRange({ from: cursor.range?.to === row.index ? cursor.range.from : row.index, to: to.index });
  cursor.setSelected(to.key);
}

function moveKeys(state: CommentState): KeyBinding[] {
  const jump = (by: 1 | -1): void => {
    const to = hunkBeside(state.rows, state.cursor.selected, by);
    if (to) state.cursor.select(to.key);
  };
  return [
    { key: 'shift+up', label: 'select', run: () => extend(state, -1) },
    { key: 'shift+down', label: 'select', run: () => extend(state, 1) },
    { key: 'shift+k', run: () => extend(state, -1) },
    { key: 'shift+j', run: () => extend(state, 1) },
    { key: ']', label: 'next change', run: () => jump(1) },
    { key: '[', label: 'previous change', run: () => jump(-1) },
  ];
}

function cardKeys(state: CommentState): KeyBinding[] {
  const { row } = state;
  if (row?.kind !== 'card') return [];
  return [
    { key: 'e', label: 'edit', run: () => state.edit(row.comment) },
    { key: 'd', label: 'remove', run: () => state.remove(row.comment) },
  ];
}

function leaveKeys(state: CommentState, { onBack, onList, onComments }: CommentWays): KeyBinding[] {
  const back = (): void => {
    if (state.chosen) state.cursor.setRange(null);
    else onBack();
  };
  return [...(state.count ? [{ key: 'n', label: `comments (${state.count})`, run: onComments }] : []), { key: 'escape', label: 'back', run: back }, { key: 'left', label: 'list', run: onList }];
}

export function useCommentKeys(focused: boolean, state: CommentState, parsed: ParsedDiff, ways: CommentWays): RowMouse {
  const menu = useMenu(state, parsed);
  const { row, cursor } = state;
  const onRow = (run: (at: CommentRow) => unknown) => (): void => {
    if (row) run(row);
  };
  /** A press of the mouse is on purpose; an Enter may have been pressed for the line that was there a moment ago. */
  const enter = onRow((at) => {
    if (at.kind !== 'line' || !state.isEnterHeld()) open(state, parsed, at);
  });
  useKeys(focused, [{ key: 'return', label: row?.kind === 'card' ? 'edit' : 'comment', lead: true, run: enter }, ...cardKeys(state), ...moveKeys(state), { key: '.', label: 'more', run: onRow(menu) }, ...leaveKeys(state, ways)]);
  /** The line the button went down on, while it is held. */
  const held = useRef<number | null>(null);
  const pick = (from: number, to: number): void => {
    if (spanOf(parsed, [from, to])) cursor.setRange({ from, to });
  };
  const press: RowMouse['press'] = (at) => {
    if (at.key === cursor.selected) open(state, parsed, at);
    else held.current = at.kind === 'line' ? at.index : null;
  };
  return {
    press,
    extend: (at) => {
      if (at.kind === 'line' && row?.kind === 'line') pick(row.index, at.index);
      else press(at);
    },
    over: (at) => {
      if (held.current === null || at.kind !== 'line') return;
      pick(held.current, at.index);
      cursor.setSelected(at.key);
    },
    release: () => {
      held.current = null;
    },
    menu: (at) => void menu(at),
  };
}
