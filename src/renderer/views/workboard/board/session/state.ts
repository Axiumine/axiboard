// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// state.ts — what this window is doing with the board: the tool, what is chosen, what is being written in, and what is open
// over it. None of it is part of the board.
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { ShapeName } from '../../../../../../shared/src/workboard/shapes';
import type { Guide } from '../../../../../../shared/src/workboard/snap';
import type { BoardElement, Box, PropsOf } from '../../../../../../shared/src/workboard/types';

export type Tool = 'select' | 'hand' | 'sticky' | 'text' | 'shape' | 'connector' | 'frame';
export type RightPanel = 'properties' | 'activity' | 'deleted';
export interface Editing {
  id: string;
  what: 'text' | 'title' | 'label';
}
export interface MenuItem {
  label: string;
  run: () => void;
  icon?: string | undefined;
  keys?: string | undefined;
  swatch?: string | undefined;
  checked?: boolean | undefined;
  disabled?: boolean | undefined;
}
export type MenuEntry = MenuItem | '-' | { heading: string };
export type Popup = { kind: 'menu'; at: { x: number; y: number }; label: string; items: MenuEntry[] } | { kind: 'insert'; mark: '/' | '@' } | { kind: 'search' };
/** Somebody changed what was being written: `mine` are the words kept here; theirs are what the board has now. */
export interface Conflict {
  id: string;
  mine: Readonly<Record<string, unknown>>;
  /** The element as it was here, to make a copy of it or bring it back. */
  was: BoardElement;
}

export interface UiState {
  tool: Tool;
  /** The tool stays after one use. */
  isToolLocked: boolean;
  shape: ShapeName;
  selection: ReadonlySet<string>;
  /** The group whose members are chosen one by one. */
  inside: string | null;
  editing: Editing | null;
  marquee: Box | null;
  draft: { box?: Box; wire?: PropsOf['connector'] } | null;
  guides: readonly Guide[];
  /** Something is being dragged. */
  isBusy: boolean;
  isSpaceDown: boolean;
  left: boolean;
  right: RightPanel | null;
  isMinimapShown: boolean;
  popup: Popup | null;
  toast: { text: string; at: number } | null;
  /** The widget whose editor is open, in place or beside the board. */
  editor: { id: string; where: 'here' | 'beside' } | null;
  conflict: Conflict | null;
  /** The names over what an agent has just added or changed. */
  marks: ReadonlyMap<string, string>;
  away: { who: string; did: 'added' | 'changed'; ids: string[] } | null;
  /** What is said aloud. */
  said: string;
  /** A change waiting for a yes, as removing a board. */
  ask: { text: string; yes: string; run: () => void } | null;
}

export type Ui = StoreApi<UiState>;

export const createUi = (): Ui =>
  createStore<UiState>(() => ({
    tool: 'select',
    isToolLocked: false,
    shape: 'roundRect',
    selection: new Set<string>(),
    inside: null,
    editing: null,
    marquee: null,
    draft: null,
    guides: [],
    isBusy: false,
    isSpaceDown: false,
    left: false,
    right: null,
    isMinimapShown: true,
    popup: null,
    toast: null,
    editor: null,
    conflict: null,
    marks: new Map<string, string>(),
    away: null,
    said: '',
    ask: null,
  }));
