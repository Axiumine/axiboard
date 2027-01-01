// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Beside the line that declares a function, a class or a type: how many symbols use it and how many implement it, from
// the project's code graph, as the desktop's editor says it ("Usages", in the editor's menu and in Settings › Editor,
// turns them off). Read when the file is shown, written to, or its graph changes; a file not in the graph shows nothing.
import type { TextareaRenderable, OptimizedBuffer, RGBA } from '@opentui/core';
import { act } from '../../ui/act';
import { messageOf, useLoaded, useShell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { isWordChar } from './code-completion';

export interface SymbolCount {
  readonly name: string;
  /** From 1. */
  readonly line: number;
  readonly users: number;
  readonly implementers: number;
}

export interface UsageHints {
  readonly symbols: readonly SymbolCount[];
  /** Whether "Usages" is on; undefined while the setting is not read. */
  readonly on: boolean | undefined;
  /** Turns it off or on, on the computer, for the desktop's editors too. */
  readonly toggle: () => void;
}

const NONE: readonly SymbolCount[] = [];

export function useUsageHints(path: string): UsageHints {
  const { link, dialogs } = useShell();
  const read = useLoaded(
    `usage-hints:${path}`,
    async (engine) => {
      const { values } = await engine.request('get-global-settings');
      const on = values.editorPrefs.usageHints;
      const answer = on ? await engine.computer('editor-usage-counts', path) : null;
      return { on, symbols: answer?.symbols ?? NONE };
    },
    ['knowledge-changed', 'global-settings-changed', 'file-changed'],
  );
  const on = read.data?.on;
  const toggle = (): void => {
    act(link, 'set-global-settings', { editorPrefs: { usageHints: !on } }).then(read.reload, (error: unknown) => dialogs.notice(messageOf(error), 'error'));
  };
  return { symbols: read.data?.symbols ?? NONE, on, toggle };
}

/** Where the line names the symbol as a word of its own; -1 when it does not. */
export function nameAt(line: string, name: string): number {
  for (let at = line.indexOf(name); at >= 0; at = line.indexOf(name, at + 1)) {
    if (!isWordChar(line.charAt(at - 1)) && !isWordChar(line.charAt(at + name.length))) return at;
  }
  return -1;
}

/** Whether the line still names the symbol the graph says it declares. */
export const declares = (line: string, name: string): boolean => nameAt(line, name) >= 0;

interface Said {
  /** What it lists. */
  readonly relation: 'usages' | 'implementations';
  readonly text: string;
}

/** What is said of a symbol, each part on its own, as the desktop's two hints. */
export function saidOf({ users, implementers }: SymbolCount): Said[] {
  const said: Said[] = [];
  if (users) said.push({ relation: 'usages', text: `used by ${users}` });
  if (implementers) said.push({ relation: 'implementations', text: `implemented by ${implementers}` });
  return said;
}

/** 'used by 3 · implemented by 1'; '' for a symbol nothing uses. */
export const hintOf = (symbol: SymbolCount): string =>
  saidOf(symbol)
    .map(({ text }) => text)
    .join(' · ');

const GAP = 2;

interface Painted {
  /** The text's lines. */
  readonly lines: readonly string[];
  readonly symbols: readonly SymbolCount[];
  readonly colour: RGBA;
}

/** Draws each symbol's hint after the end of its line, where the screen has room for it; none while lines wrap. */
export function paintHints(area: TextareaRenderable, buffer: OptimizedBuffer, { lines, symbols, colour }: Painted): void {
  if (area.wrapMode !== 'none') return;
  const { offsetX, offsetY } = area.editorView.getViewport();
  for (const symbol of symbols) {
    const line = lines[symbol.line - 1];
    const row = symbol.line - 1 - offsetY;
    if (line === undefined || row < 0 || row >= area.height || !declares(line, symbol.name)) continue;
    const column = Math.max(0, area.editBuffer.measureText(line) - offsetX) + GAP;
    const text = plainText(hintOf(symbol)).slice(0, Math.max(0, area.width - column));
    if (text) buffer.drawText(text, area.x + column, area.y + row, colour);
  }
}
