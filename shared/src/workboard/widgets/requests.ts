// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// requests.ts — what a widget asks of the computer. The ways are the same for every widget, and the widget is one of the
// things they say: a new one needs no channel of its own, here or on a paired device.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { DiagramSource } from '../layout/diagram';
import type { NewElement } from '../types';
import type { WidgetData } from './widget';

/**
 * `read`: what it shows now. `act`: to do something with it, which only the widget knows. `list`: what there is to choose
 * from, for the Insert menu. `make`: to make what a new one will show, as a file.
 */
type WidgetRequest = { widget: string } & ({ do: 'read'; data: WidgetData } | { do: 'act'; data: WidgetData; action: Readonly<Record<string, unknown>> } | { do: 'list'; query: string } | { do: 'make'; fields: Readonly<Record<string, unknown>> });

/** One that can be put on a board. */
interface WidgetChoice {
  label: string;
  hint: string;
  data: WidgetData;
}
type WidgetAnswer = { ok: true; value?: unknown; choices?: WidgetChoice[]; data?: WidgetData } | { ok: false; error: string };

/** What the Markdown widget reads: the text and its version, or that the file is not there. */
type MarkdownRead = { text: string; version: string } | { missing: true };
/** What a change of the text answers. `changed`: the file has other words now, and nothing was written. */
type MarkdownSaved = { saved: true; version: string } | { changed: true; version: string };
/**
 * What the Diagram and Layout widgets read: the elements of their file, with their places from 0, 0, and its version; or
 * that the file is not there, or is not one that can be shown.
 */
type DrawingRead = { elements: readonly NewElement[]; version: string; diagram?: DiagramSource } | { missing: true } | { error: string };
/** What the File widget reads. */
type FileAbout = { size: number; modified: number } | { missing: true };

export type { DrawingRead, FileAbout, MarkdownRead, MarkdownSaved, WidgetAnswer, WidgetChoice, WidgetRequest };
