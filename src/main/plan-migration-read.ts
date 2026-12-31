// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Reading the text of a plan: the old files of a project (the phases and items of a tracker, the todos of a
// todos file) and a plan written as text.

import * as planParser from '../../shared/src/plan-parser';
import * as serializer from '../../shared/src/plan-serializer';
import { present } from '../common/present';
import { toLf } from './plan-store';

type FilePhase = { text: string; done: boolean | null; items: { text: string; done: boolean }[] };

type FileEntry = { text: string; done: boolean };

/** The first line with text, when it is a level-1 heading: the file's title, which is not kept. */
function titleLine(lines: string[]): number {
  const first = lines.findIndex((line) => line.trim());
  return first >= 0 && /^#\s/.test(present(lines[first], 'title line').trim()) ? first : -1;
}

/** The tick and the words of a checkbox line that has some; null for any other line. */
function boxOf(line: string): FileEntry | null {
  const box = planParser.CHECKBOX_RE.exec(line);
  const text = box ? serializer.oneLine(box[4]) : '';
  return box && text ? { text, done: box[2] !== ' ' } : null;
}

/** A tracker as far as it is read: its phases, and the one the next box goes under. */
interface Tracker {
  phases: FilePhase[];
  current: FilePhase | null;
}

/** A line of a tracker that has phase headings: a new phase, or an item of the last one. False for any other line. */
function readHeaded(read: Tracker, line: string): boolean {
  const heading = planParser.HEADING_RE.exec(line);
  if (heading && heading[1] === '##') {
    // A heading with no words is no phase, and the boxes under it go nowhere.
    read.current = { text: serializer.oneLine(heading[4]), done: heading[3] ? heading[3] !== ' ' : null, items: [] };
    if (!read.current.text) return false;
    read.phases.push(read.current);
    return true;
  }
  const box = boxOf(line);
  if (!box || !read.current) return false;
  read.current.items.push(box);
  return true;
}

/** A line of a tracker without phase headings: a box at the start of the line is a phase, one under it is its item. */
function readUnheaded(read: Tracker, line: string): boolean {
  const box = boxOf(line);
  if (!box) return false;
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- one character at the start of the line, with nothing repeated
  if (!/^\s/.test(line)) {
    read.current = { ...box, items: [] };
    read.phases.push(read.current);
    return true;
  }
  if (!read.current) return false;
  read.current.items.push(box);
  return true;
}

/**
 * The phases of a tracker, read as plan-parser reads them, and the lines it
 * leaves out. A checkbox under a top-level item of a tracker without phase
 * headings becomes an item of that phase (the parser did not show it).
 */
function readTracker(text: string): { phases: FilePhase[]; notes: string[] } {
  const lines = text.split(/\r?\n/);
  const skip = titleLine(lines);
  const read: Tracker = { phases: [], current: null };
  const notes: string[] = [];
  const readLine = lines.some((line) => planParser.HEADING_RE.exec(line)?.[1] === '##') ? readHeaded : readUnheaded;
  lines.forEach((line, i) => {
    if (i === skip || !line.trim()) return;
    if (!readLine(read, line)) notes.push(line);
  });
  return { phases: read.phases, notes };
}

/** The todos of a todos file, and the lines that are not one. */
function readTodos(text: string): { todos: FileEntry[]; notes: string[] } {
  const lines = text.split(/\r?\n/);
  const skip = titleLine(lines);
  const todos: FileEntry[] = [];
  const notes: string[] = [];
  lines.forEach((line, i) => {
    if (i === skip || !line.trim()) return;
    const box = boxOf(line);
    if (box) todos.push(box);
    else notes.push(line);
  });
  return { todos, notes };
}

/** What ends a line for a regular expression: the words of a heading or of a list item hold none of these. */
const LINE_END = /[\n\r\u2028\u2029]/;

/** A checkbox at the start of what follows the mark of a heading or of a list item, and the text after it. */
function afterBox(text: string): { tick: string | undefined; rest: string } {
  const box = /^\[([ xX])]\s+/.exec(text);
  return box ? { tick: box[1], rest: text.slice(box[0].length) } : { tick: undefined, rest: text };
}

/** A heading's words without the blanks at its end, nor the "#"s that close it, which a blank sets apart. */
function withoutClosing(text: string): string {
  const body = text.trimEnd();
  let start = body.length;
  while (body[start - 1] === '#') start--;
  const before = body.slice(0, start);
  const title = before.trimEnd();
  return start < body.length && title.length < before.length ? title : body;
}

interface Heading {
  level: string;
  tick: string | undefined;
  title: string;
}

function headingOf(line: string): Heading | null {
  const mark = /^(#{1,6})\s+/.exec(line);
  if (!mark) return null;
  const { tick, rest } = afterBox(line.slice(mark[0].length));
  const title = withoutClosing(rest);
  return LINE_END.test(title) ? null : { level: present(mark[1], 'heading mark'), tick, title };
}

/** A bullet, a numbered step or a checkbox, at any depth. */
function listItemOf(line: string): { tick: string | undefined; rest: string } | null {
  const mark = /^\s*(?:[-*+]|\d+[.)])\s+/.exec(line);
  if (!mark) return null;
  const item = afterBox(line.slice(mark[0].length));
  return LINE_END.test(item.rest) ? null : item;
}

/** A plan written as text, as far as it is read. */
interface Steps {
  phases: FilePhase[];
  /** The items before the first heading that makes a phase. */
  loose: FilePhase['items'];
  title: string;
  current: FilePhase | null;
}

function addHeading(steps: Steps, heading: Heading): void {
  const text = serializer.oneLine(heading.title);
  if (heading.level === '#') {
    if (!steps.title) steps.title = text;
    steps.current = null;
    return;
  }
  steps.current = text ? { text, done: heading.tick ? heading.tick !== ' ' : null, items: [] } : null;
  if (steps.current) steps.phases.push(steps.current);
}

function addItem(steps: Steps, line: string): void {
  const item = listItemOf(line);
  const text = item ? serializer.oneLine(item.rest) : '';
  if (!item || !text) return;
  (steps.current ? steps.current.items : steps.loose).push({ text, done: item.tick ? item.tick !== ' ' : false });
}

/** Tells of each line, in turn, whether it belongs to a code block: a fence, or a line between two. */
function codeBlocks(): (line: string) => boolean {
  let fence: string | null = null;
  return (line) => {
    const fenceMark = /^\s*(`{3,}|~{3,})/.exec(line);
    if (!fenceMark) return fence !== null;
    const mark = present(fenceMark[1], 'fence mark');
    if (!fence) fence = mark;
    else if (mark.startsWith(fence)) fence = null;
    return true;
  };
}

/**
 * The phases of a plan written as text (a plan-mode plan of Claude Code): each
 * heading of level 2 or deeper with list items under it is a phase, and those
 * items (bullets, numbered steps or checkboxes, at any depth) are its items.
 * Items before the first such heading make a phase named after the plan's
 * title (its level-1 heading, else `fallbackTitle`). Code blocks are skipped,
 * and a heading with no items is left out.
 */
function readPlanSteps(text: string, fallbackTitle: string): FilePhase[] {
  const steps: Steps = { phases: [], loose: [], title: '', current: null };
  const isCode = codeBlocks();
  for (const line of toLf(text).split('\n')) {
    if (isCode(line)) continue;
    const heading = headingOf(line);
    if (heading) addHeading(steps, heading);
    else addItem(steps, line);
  }
  const phases = steps.phases.filter((phase) => phase.items.length);
  return steps.loose.length ? [{ text: steps.title || serializer.oneLine(fallbackTitle) || 'Plan', done: null, items: steps.loose }, ...phases] : phases;
}

export { readTracker, readTodos, readPlanSteps };
export type { FilePhase };
