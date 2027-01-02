// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// file.ts — a board, a diagram or a layout as a file (.workboard.json): how it is written and how one is read. A file can
// come from anyone, so every element of it is looked at before it is shown or changed.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { checkElement } from './check';
import { isRecord } from './fields';
import { sourceCheck, type DiagramSource } from './layout/diagram';
import { LIMITS } from './limits';
import type { NewElement, Paper } from './types';

const FORMAT = 'axiboard-workboard';
/** The version of a board as a file. */
const FORMAT_VERSION = 1;

interface BoardFile {
  name: string;
  paper?: Paper;
  elements: readonly NewElement[];
  /** What a diagram is drawn from, so that it can be changed. */
  diagram?: DiagramSource;
}

const writeBoardFile = ({ name, paper, elements, diagram }: BoardFile): string => `${JSON.stringify({ format: FORMAT, version: FORMAT_VERSION, name, ...(paper && { paper }), ...(diagram && { diagram }), elements }, null, 1)}\n`;

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** What is wrong with the elements of a file; null when nothing is. */
function wrongElements(elements: unknown): string | null {
  if (!Array.isArray(elements)) return 'elements must be a list';
  if (elements.length > LIMITS.elements) return `at most ${LIMITS.elements} elements`;
  const ids = new Set<unknown>();
  for (const [index, element] of elements.entries()) {
    const read = checkElement(element, `elements[${index}]`);
    if (!read.ok) return read.error;
    if (ids.has(read.element.id)) return `two elements have the id ${read.element.id}`;
    ids.add(read.element.id);
  }
  return null;
}

type Read = { ok: true; file: BoardFile } | { ok: false; error: string };

function readBoardFile(text: string): Read {
  const value = parsed(text);
  if (!isRecord(value) || value['format'] !== FORMAT) return { ok: false, error: 'This is not a Workboard file.' };
  const { version, name, paper, elements, diagram } = value;
  if (version !== FORMAT_VERSION) return { ok: false, error: 'This file was written by a newer version of Axiboard.' };
  const wrong = wrongElements(elements) ?? (diagram === undefined ? null : sourceCheck(diagram, 'diagram'));
  if (wrong) return { ok: false, error: `This Workboard file cannot be read: ${wrong}.` };
  const file = { name: typeof name === 'string' ? name : '', elements: elements as NewElement[] };
  return { ok: true, file: { ...file, ...(typeof paper === 'string' && { paper: paper as Paper }), ...(diagram !== undefined && { diagram: diagram as DiagramSource }) } };
}

export type { BoardFile };
export { readBoardFile, writeBoardFile };
