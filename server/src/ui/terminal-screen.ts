// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The history of an embedded terminal: to scroll it, read it and mark a piece of it. OpenTUI 0.9.19 scrolls its terminal
// only with the wheel, which a program that takes the mouse would get, and reads only what was painted. So this calls the
// native functions its renderable keeps to itself. The version is pinned: the tests fail if they change.
import type { EmbeddedTerminalRenderable } from '@opentui/core';

/** A cell of what is on screen: 0, 0 is the first. */
export interface Cell {
  readonly x: number;
  readonly y: number;
}

export interface Position {
  /** Rows up from the live screen: 0 there. */
  readonly offset: number;
  /** All the rows, those on screen included. */
  readonly total: number;
  /** The rows on screen. */
  readonly visible: number;
}

export interface TerminalScreen {
  readonly cols: () => number;
  readonly position: () => Position;
  /** Negative goes up, into the history. */
  readonly scrollBy: (rows: number) => void;
  /** The text from one cell to another, both taken. Rows that are one line wrapped come joined. */
  readonly read: (from: Cell, to: Cell) => string;
  /** Marks those cells, as a selection of the mouse does. */
  readonly mark: (from: Cell, to: Cell) => void;
  readonly unmark: () => void;
}

/** The native functions of OpenTUI that are called here: each takes the terminal's context and handle first. */
interface Native {
  readonly contextEmbeddedTerminalScroll: (context: unknown, handle: unknown, rows: number) => void;
  readonly contextEmbeddedTerminalSetSelection: (context: unknown, handle: unknown, from: Cell, to: Cell) => void;
  readonly contextEmbeddedTerminalGetSelectedText: (context: unknown, handle: unknown) => Uint8Array;
  readonly contextEmbeddedTerminalClearSelection: (context: unknown, handle: unknown) => void;
}

const NAMES: readonly (keyof Native)[] = ['contextEmbeddedTerminalScroll', 'contextEmbeddedTerminalSetSelection', 'contextEmbeddedTerminalGetSelectedText', 'contextEmbeddedTerminalClearSelection'];

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null;
const isNative = (value: unknown): value is Native => isObject(value) && NAMES.every((name) => typeof Reflect.get(value, name) === 'function');
const isHandle = (value: unknown): value is { readonly context: unknown } => isObject(value) && 'context' in value;

/** What can be done with the history of a terminal on screen, or null when this OpenTUI cannot. */
export function screenOf(terminal: EmbeddedTerminalRenderable): TerminalScreen | null {
  const lib: unknown = Reflect.get(terminal, 'lib');
  const handle: unknown = Reflect.get(terminal, 'handle');
  if (!isNative(lib) || !isHandle(handle)) return null;
  const mark = (from: Cell, to: Cell): void => {
    lib.contextEmbeddedTerminalSetSelection(handle.context, handle, from, to);
    terminal.requestRender();
  };
  const unmark = (): void => {
    lib.contextEmbeddedTerminalClearSelection(handle.context, handle);
    terminal.requestRender();
  };
  return {
    cols: () => terminal.width,
    position: () => terminal.getScroll(),
    scrollBy: (rows) => {
      if (rows === 0) return;
      lib.contextEmbeddedTerminalScroll(handle.context, handle, rows);
      terminal.requestRender();
    },
    read: (from, to) => {
      mark(from, to);
      const text = new TextDecoder().decode(lib.contextEmbeddedTerminalGetSelectedText(handle.context, handle));
      unmark();
      return text;
    },
    mark,
    unmark,
  };
}
