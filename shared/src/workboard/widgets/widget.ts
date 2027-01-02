// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// widget.ts — what a widget says of itself: where it is in the menus, what it holds, and how it reads in a text. To the board
// every widget is the same; only its own files know what is in `data`.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { Point } from '../types';

type WidgetData = Readonly<Record<string, unknown>>;
type WidgetGroup = 'documents' | 'content' | 'data' | 'project' | 'overview';

interface WidgetDef<Id extends string = string> {
  id: Id;
  title: string;
  about: string;
  group: WidgetGroup;
  /** An icon by name: each app has its own figure for it. */
  icon: string;
  /** The size it is added with, and the smallest it can be. */
  size: Point;
  min: Point;
  /** The version of `data` that this app writes. */
  version: number;
  /** What is wrong with what it is to hold, in words for who sent it; null when nothing is. */
  check(data: WidgetData): string | null;
  /** What it held in an older version, as it is now; null when it cannot be read. */
  upgrade?(data: WidgetData, from: number): WidgetData | null;
  /** What it is, in a line: in the list of the elements, for the search, for agents, and read aloud. */
  summary(data: WidgetData): string;
  /** What it is in the Markdown of its board. */
  markdown(data: WidgetData): string;
  /**
   * What an agent may put in an `add` of it, in words and by name; `changes` are those of them that change what it shows
   * once it is on a board; and an example.
   */
  agent: { fields: string; keys: readonly string[]; changes: readonly string[]; example: Readonly<Record<string, unknown>> };
  /** Where a double click writes in it: where it stands, or beside the board; null for one that only shows. */
  edits: 'place' | 'beside' | null;
}

const textOf = (data: WidgetData, name: string): string => {
  const value = data[name];
  return typeof value === 'string' ? value : '';
};

export type { WidgetData, WidgetDef, WidgetGroup };
export { textOf };
