// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// plan-parser.js — plan-tracker.md and todos.md as data.
//
// One file for both sides: the renderer loads it as a classic script (the
// functions land on window), main requires it (module.exports). Keeping a
// single parser means the page, the file watcher and the tests agree on what
// a phase, an item and a tick are.
//
// A tracker is markdown: every level-2 heading is a phase, the "- [ ]" lines
// under it are its items. A heading may carry its own checkbox
// ("## [x] Phase 1: …"). A phase is done when its heading is ticked, or when
// it has items and all of them are ticked. A tracker with no level-2 headings
// is read as one phase per top-level item. A todo file is just its items.

import { textOf } from './text-of';

type PlanItem = { line: number; text: string; done: boolean };
type PlanPhase = {
  title: string;
  line: number;
  /** The heading's own checkbox: null when it has none. */
  headingDone: boolean | null;
  items: PlanItem[];
  /** Set on a phase made from a top-level item of a tracker with no phase headings. */
  single?: boolean;
  /** How many of its items are ticked. */
  ticked: number;
  done: boolean;
};
type ParsedPlan = { phases: PlanPhase[]; done: number; total: number; next: PlanPhase | null };
type LineEdit = { ok: boolean; content: string; text: string | null; previous?: string };

// A phase before its ticks are counted.
type DraftPhase = Omit<PlanPhase, 'ticked' | 'done'>;

// The words start where the blanks before them end: a pattern that could share the blanks out takes quadratic time.
const CHECKBOX_RE = /^(\s*[-*]\s+\[)([ xX])(]\s*)(\S.*|)$/;
const HEADING_RE = /^(#{1,6})(\s+)(?:\[([ xX])]\s+|)(\S.*|)$/;

function splitLines(text: string | null | undefined): string[] {
  return textOf(text || '').split(/\r?\n/);
}

/** The item of line `i` of a file, if that line is one. */
function itemAt(line: string, i: number): PlanItem | null {
  const m = CHECKBOX_RE.exec(line);
  if (!m) return null;
  const [, , tick, , text = ''] = m;
  return { line: i, text: text.trim(), done: tick !== ' ' };
}

/** A phase for each level-2 heading, with the items under it. */
function headedPhases(lines: string[]): DraftPhase[] {
  const phases: DraftPhase[] = [];
  let current: DraftPhase | null = null;
  for (const [i, line] of lines.entries()) {
    const [, hashes = '', , tick, title = ''] = HEADING_RE.exec(line) || [];
    if (hashes.length === 2) {
      current = { title: title.trim(), line: i, headingDone: tick ? tick !== ' ' : null, items: [] };
      phases.push(current);
      continue;
    }
    const item = itemAt(line, i);
    if (item && current) current.items.push(item);
  }
  return phases;
}

/** With no phases written yet, each top-level item stands for one. */
function singlePhases(lines: string[]): DraftPhase[] {
  const phases: DraftPhase[] = [];
  for (const [i, line] of lines.entries()) {
    const item = itemAt(line, i);
    if (item && !/^\s/.test(line)) phases.push({ title: item.text, line: i, headingDone: item.done, items: [], single: true });
  }
  return phases;
}

/** The phase with its ticks counted: done by its heading's tick, or without a checkbox there when all its items are ticked. */
function countTicks(p: DraftPhase): PlanPhase {
  return {
    ...p,
    ticked: p.items.filter((it) => it.done).length,
    done: p.headingDone === true || (p.headingDone === null && p.items.length > 0 && p.items.every((it) => it.done)),
  };
}

function parsePlan(content: string | null | undefined): ParsedPlan {
  if (!content) return { phases: [], done: 0, total: 0, next: null };
  const lines = splitLines(content);
  const headed = headedPhases(lines);
  const counted = (headed.length ? headed : singlePhases(lines)).map(countTicks);
  const done = counted.filter((p) => p.done).length;
  const next = counted.find((p) => !p.done) || null;
  return { phases: counted, done, total: counted.length, next };
}

function parseTodos(content: string | null | undefined): PlanItem[] {
  const items: PlanItem[] = [];
  if (!content) return items;
  for (const [i, line] of splitLines(content).entries()) {
    const item = itemAt(line, i);
    if (item) items.push(item);
  }
  return items;
}

/**
 * Tick or untick one line: an item, or a heading (a heading without a
 * checkbox gets one). Returns { ok, content, text } and leaves other lines
 * byte-for-byte alone.
 */
function toggleLine(content: string, lineNo: number, done: boolean): LineEdit {
  const lines = splitLines(content);
  const line = lines[lineNo];
  if (line === undefined) return { ok: false, content, text: null };
  const item = CHECKBOX_RE.exec(line);
  if (item) {
    const [, head, , tail, text = ''] = item;
    lines[lineNo] = `${head}${done ? 'x' : ' '}${tail}${text}`;
    return { ok: true, content: lines.join('\n'), text: text.trim() };
  }
  const h = HEADING_RE.exec(line);
  if (h) {
    const [, hashes, space, , title = ''] = h;
    lines[lineNo] = `${hashes}${space}[${done ? 'x' : ' '}] ${title}`;
    return { ok: true, content: lines.join('\n'), text: title.trim() };
  }
  return { ok: false, content, text: null };
}

/** Replace the text of one checkbox line, keeping its indent, bullet and tick. */
function setLineText(content: string, lineNo: number, text: string | null | undefined): LineEdit {
  const lines = splitLines(content);
  const line = lines[lineNo];
  const item = line === undefined ? null : CHECKBOX_RE.exec(line);
  const clean = textOf(text || '').trim();
  if (!item || !clean) return { ok: false, content, text: null };
  const [, head, tick, tail, previous = ''] = item;
  lines[lineNo] = `${head}${tick}${tail}${clean}`;
  return { ok: true, content: lines.join('\n'), text: clean, previous: previous.trim() };
}

/** Append "- [ ] text" at the end, starting the file with a heading when it is empty. */
function appendItem(content: string | null | undefined, text: string, heading?: string | null): string {
  let out = textOf(content || '');
  if (!out.trim()) out = heading ? `# ${heading}\n\n` : '';
  if (out && !out.endsWith('\n')) out += '\n';
  return out + `- [ ] ${textOf(text).trim()}\n`;
}

/** Item texts that are ticked, for diffing two versions of a file. */
function tickedTexts(content: string | null | undefined): Set<string> {
  const out = new Set<string>();
  for (const it of parseTodos(content)) if (it.done) out.add(it.text);
  for (const p of parsePlan(content).phases) if (p.headingDone === true) out.add(p.title);
  return out;
}

export type { PlanItem, PlanPhase, ParsedPlan, LineEdit };

export { CHECKBOX_RE, HEADING_RE, parsePlan, parseTodos, toggleLine, setLineText, appendItem, tickedTexts };
