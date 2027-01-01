// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Vim mode, as the desktop's setting turns it on: normal, insert, visual and visual line, counts, motions, the
// operators d, c, y, > and <, the register, and the keys that leave for the editor (undo, redo, find, the ':' line).
// A key, the text and where the cursor is in; the new state, text and cursor out. Nothing of it draws.
import type { IndentationSetting } from '@axiboard/shared/editor-text';
import { cursorAt, type Doc } from './editor-doc';
import { indentLines, insert, joinLines, newLine, outdentLines } from './editor-lines';
import { firstWritten, lineEnd, lineStart, motionOf, type Motion } from './editor-vim-motions';

export type VimMode = 'normal' | 'insert' | 'visual' | 'visual line';

export interface Vim {
  readonly mode: VimMode;
  /** The keys of a command not complete yet: 'd', 'g', 'r', '>'. */
  readonly pending: string;
  readonly count: number;
  readonly register: { readonly text: string; readonly lines: boolean };
  /** Where the visual selection started, and where its cursor is. */
  readonly anchor: number;
  readonly head: number;
}

export const NORMAL: Vim = { mode: 'normal', pending: '', count: 0, register: { text: '', lines: false }, anchor: 0, head: 0 };

export type VimAct = 'undo' | 'redo' | 'find' | 'next' | 'previous' | 'ex';

interface VimStep {
  readonly vim: Vim;
  readonly doc?: Doc;
  /** What the editor does for it. */
  readonly act?: VimAct;
}

interface VimOn {
  readonly vim: Vim;
  readonly doc: Doc;
  readonly indent: IndentationSetting;
}

/** The state once a command is done: nothing pending. */
const done = (vim: Vim, mode: VimMode = 'normal'): Vim => ({ ...vim, mode, pending: '', count: 0 });

const at = (on: VimOn): number => on.doc.from;

const moveTo = (on: VimOn, to: number, mode: VimMode = 'normal'): VimStep => ({ vim: done(on.vim, mode), doc: cursorAt(on.doc.text, to) });

/** The cursor of normal mode is on a character: never past the last one of a line that has one. */
const onChar = (text: string, to: number): number => Math.max(lineStart(text, to), Math.min(to, lineEnd(text, to) - 1));

interface Cut {
  readonly from: number;
  readonly to: number;
  readonly lines: boolean;
}

function cutOf(on: VimOn, motion: Motion): Cut {
  const { text } = on.doc;
  const [from, to] = [Math.min(at(on), motion.to), Math.max(at(on), motion.to)];
  if (motion.lines) return { from: lineStart(text, from), to: lineEnd(text, to), lines: true };
  return { from, to: motion.inclusive ? to + 1 : to, lines: false };
}

/** The lines of a cut gone, with one of the line breaks around them. */
function withoutLines(text: string, { from, to }: Cut): Doc {
  const after = to < text.length;
  const out = text.slice(0, after ? from : Math.max(0, from - 1)) + text.slice(after ? to + 1 : to);
  return cursorAt(out, firstWritten(out, Math.min(from, out.length)));
}

type Operator = (on: VimOn, cut: Cut) => VimStep;

const taken = (on: VimOn, { from, to, lines }: Cut): Vim => ({ ...on.vim, register: { text: on.doc.text.slice(from, to), lines } });

const remove: Operator = (on, cut) => {
  const vim = done(taken(on, cut));
  if (cut.lines) return { vim, doc: withoutLines(on.doc.text, cut) };
  const text = on.doc.text.slice(0, cut.from) + on.doc.text.slice(cut.to);
  return { vim, doc: cursorAt(text, onChar(text, cut.from)) };
};

const change: Operator = (on, cut) => {
  const from = cut.lines ? firstWritten(on.doc.text, cut.from) : cut.from;
  const text = on.doc.text.slice(0, from) + on.doc.text.slice(cut.to);
  return { vim: done(taken(on, cut), 'insert'), doc: cursorAt(text, from) };
};

const yank: Operator = (on, cut) => ({ vim: done(taken(on, cut)), doc: cursorAt(on.doc.text, cut.lines ? at(on) : cut.from) });

const indenting =
  (by: typeof indentLines): Operator =>
  (on, cut) => {
    const doc = by({ text: on.doc.text, from: cut.from, to: cut.to }, on.indent) ?? on.doc;
    return { vim: done(on.vim), doc: cursorAt(doc.text, firstWritten(doc.text, cut.from)) };
  };

const OPERATORS: Readonly<Record<string, Operator>> = { d: remove, c: change, y: yank, '>': indenting(indentLines), '<': indenting(outdentLines) };

/** The lines of `count` lines from the cursor's. */
function wholeLines(on: VimOn, count: number): Cut {
  const { text } = on.doc;
  let to = lineEnd(text, at(on));
  for (let n = 1; n < count && to < text.length; n += 1) to = lineEnd(text, to + 1);
  return { from: lineStart(text, at(on)), to, lines: true };
}

function operate(on: VimOn, operator: Operator, key: string): VimStep {
  const { vim } = on;
  if (key === vim.pending) return operator(on, wholeLines(on, vim.count || 1));
  const motion = motionOf(key, { text: on.doc.text, at: at(on), count: vim.count });
  return motion ? operator(on, cutOf(on, motion)) : { vim: done(vim) };
}

function put(on: VimOn, before: boolean): VimStep {
  const { text } = on.doc;
  const { register } = on.vim;
  if (!register.text && !register.lines) return { vim: done(on.vim) };
  if (register.lines) {
    const from = before ? lineStart(text, at(on)) : lineEnd(text, at(on));
    const piece = before ? `${register.text}\n` : `\n${register.text}`;
    const out = text.slice(0, from) + piece + text.slice(from);
    return { vim: done(on.vim), doc: cursorAt(out, firstWritten(out, before ? from : from + 1)) };
  }
  const from = before ? at(on) : Math.min(at(on) + 1, lineEnd(text, at(on)));
  return { vim: done(on.vim), doc: cursorAt(text.slice(0, from) + register.text + text.slice(from), from + register.text.length - 1) };
}

const openLine = (on: VimOn, above: boolean): VimStep => {
  const { text } = on.doc;
  if (!above) return { vim: done(on.vim, 'insert'), doc: newLine(cursorAt(text, lineEnd(text, at(on))), on.indent) };
  const start = lineStart(text, at(on));
  const lead = text.slice(start, firstWritten(text, at(on)));
  return { vim: done(on.vim, 'insert'), doc: { ...insert(cursorAt(text, start), `${lead}\n`), from: start + lead.length, to: start + lead.length } };
};

const visual = (on: VimOn, mode: 'visual' | 'visual line'): VimStep => extend({ ...on, vim: { ...done(on.vim, mode), anchor: at(on), head: at(on) } }, at(on));

/** The selection from the anchor to the cursor, whole lines in visual line mode. */
function extend(on: VimOn, head: number): VimStep {
  const { text } = on.doc;
  const vim = { ...on.vim, pending: '', count: 0, head };
  const [low, high] = [Math.min(vim.anchor, head), Math.max(vim.anchor, head)];
  const byLine = vim.mode === 'visual line';
  return { vim, doc: { text, from: byLine ? lineStart(text, low) : low, to: byLine ? lineEnd(text, high) : Math.min(text.length, high + 1) } };
}

const act = (on: VimOn, name: VimAct): VimStep => ({ vim: done(on.vim), act: name });

const erase = (on: VimOn, direction: 1 | -1): VimStep => {
  const { text } = on.doc;
  const count = on.vim.count || 1;
  const cut = direction > 0 ? { from: at(on), to: Math.min(lineEnd(text, at(on)), at(on) + count) } : { from: Math.max(lineStart(text, at(on)), at(on) - count), to: at(on) };
  return cut.from === cut.to ? { vim: done(on.vim) } : remove(on, { ...cut, lines: false });
};

const toEnd = (on: VimOn, operator: Operator): VimStep => operator(on, { from: at(on), to: lineEnd(on.doc.text, at(on)), lines: false });

const joined = (on: VimOn): VimStep => {
  const doc = joinLines(cursorAt(on.doc.text, at(on)));
  return doc ? { vim: done(on.vim), doc: cursorAt(doc.text, onChar(doc.text, at(on))) } : { vim: done(on.vim) };
};

const otherCase = (on: VimOn): VimStep => {
  const { text } = on.doc;
  const char = text.charAt(at(on));
  if (!char || char === '\n') return { vim: done(on.vim) };
  const flipped = char === char.toUpperCase() ? char.toLowerCase() : char.toUpperCase();
  const out = text.slice(0, at(on)) + flipped + text.slice(at(on) + 1);
  return { vim: done(on.vim), doc: cursorAt(out, onChar(out, at(on) + 1)) };
};

const COMMANDS: ReadonlyMap<string, (on: VimOn) => VimStep> = new Map<string, (on: VimOn) => VimStep>([
  ['i', (on) => moveTo(on, at(on), 'insert')],
  ['a', (on) => moveTo(on, Math.min(at(on) + 1, lineEnd(on.doc.text, at(on))), 'insert')],
  ['I', (on) => moveTo(on, firstWritten(on.doc.text, at(on)), 'insert')],
  ['A', (on) => moveTo(on, lineEnd(on.doc.text, at(on)), 'insert')],
  ['o', (on) => openLine(on, false)],
  ['O', (on) => openLine(on, true)],
  ['v', (on) => visual(on, 'visual')],
  ['V', (on) => visual(on, 'visual line')],
  ['x', (on) => erase(on, 1)],
  ['X', (on) => erase(on, -1)],
  ['D', (on) => toEnd(on, remove)],
  ['C', (on) => toEnd(on, change)],
  ['Y', (on) => yank(on, wholeLines(on, on.vim.count || 1))],
  ['p', (on) => put(on, false)],
  ['P', (on) => put(on, true)],
  ['J', joined],
  ['~', otherCase],
  ['u', (on) => act(on, 'undo')],
  ['ctrl+r', (on) => act(on, 'redo')],
  ['/', (on) => act(on, 'find')],
  ['n', (on) => act(on, 'next')],
  ['N', (on) => act(on, 'previous')],
  [':', (on) => act(on, 'ex')],
]);

/** The keys that wait for one more: an operator, `g`, `r`. */
const PREFIXES: ReadonlySet<string> = new Set(['d', 'c', 'y', '>', '<', 'g', 'r']);

function replaceChar(on: VimOn, key: string): VimStep {
  const { text } = on.doc;
  const char = text.charAt(at(on));
  if (key.length !== 1 || !char || char === '\n') return { vim: done(on.vim) };
  return { vim: done(on.vim), doc: cursorAt(text.slice(0, at(on)) + key + text.slice(at(on) + 1), at(on)) };
}

const isDigit = (key: string, count: number): boolean => key.length === 1 && key >= (count ? '0' : '1') && key <= '9';

/** What waits for one more key takes it. */
function completed(on: VimOn, key: string): VimStep | null {
  const { pending, count } = on.vim;
  if (pending === 'r') return replaceChar(on, key);
  if (pending === 'g') {
    const motion = key === 'g' ? motionOf('gg', { text: on.doc.text, at: at(on), count }) : null;
    return motion ? moveTo(on, motion.to) : { vim: done(on.vim) };
  }
  const operator = OPERATORS[pending];
  if (!operator) return null;
  // `d2w`: the count may come after the operator too.
  if (isDigit(key, count)) return { vim: { ...on.vim, count: count * 10 + Number(key) } };
  if (key === 'g') return { vim: { ...on.vim, pending: `${pending}g` } };
  return operate(on, operator, key);
}

/** `dgg`, `ygg`: an operator up to a line. */
function toTop(on: VimOn, key: string): VimStep | null {
  const [first = '', second] = on.vim.pending;
  const operator = OPERATORS[first];
  if (second !== 'g' || !operator) return null;
  const motion = key === 'g' ? motionOf('gg', { text: on.doc.text, at: at(on), count: on.vim.count }) : null;
  return motion ? operator(on, cutOf(on, motion)) : { vim: done(on.vim) };
}

function normalKey(on: VimOn, key: string): VimStep {
  const { vim } = on;
  const pending = toTop(on, key) ?? completed(on, key);
  if (pending) return pending;
  if (isDigit(key, vim.count)) return { vim: { ...vim, count: vim.count * 10 + Number(key) } };
  if (PREFIXES.has(key)) return { vim: { ...vim, pending: key } };
  const command = COMMANDS.get(key);
  if (command) return command(on);
  const motion = motionOf(key, { text: on.doc.text, at: at(on), count: vim.count });
  return motion ? moveTo(on, onChar(on.doc.text, motion.to)) : { vim: done(vim) };
}

const VISUAL_OPERATORS: Readonly<Record<string, Operator>> = { d: remove, x: remove, c: change, s: change, y: yank, '>': indenting(indentLines), '<': indenting(outdentLines) };

/** The keys that end or change a visual selection: Escape, v and V. */
function visualModeKey(on: VimOn, key: string): VimStep | null {
  const { vim, doc } = on;
  const own = key === 'v' ? 'visual' : 'visual line';
  const switches = key === 'v' || key === 'V';
  if (key === 'escape' || (switches && vim.mode === own)) return { vim: done(vim), doc: cursorAt(doc.text, vim.head) };
  return switches ? extend({ ...on, vim: { ...vim, mode: own } }, vim.head) : null;
}

/** A motion moves the end of the selection; `g` waits for a second `g`. */
function visualMotion(on: VimOn, key: string): VimStep {
  const { vim, doc } = on;
  if (key === 'g' && !vim.pending) return { vim: { ...vim, pending: 'g' } };
  const name = vim.pending === 'g' && key === 'g' ? 'gg' : key;
  const motion = motionOf(name, { text: doc.text, at: vim.head, count: vim.count });
  return motion ? extend(on, Math.min(motion.to, Math.max(0, doc.text.length - 1))) : { vim: done(vim, vim.mode) };
}

function visualKey(on: VimOn, key: string): VimStep {
  const { vim, doc } = on;
  const changed = visualModeKey(on, key);
  if (changed) return changed;
  const operator = VISUAL_OPERATORS[key];
  if (operator) return operator({ ...on, doc: cursorAt(doc.text, doc.from) }, { from: doc.from, to: doc.to, lines: vim.mode === 'visual line' });
  return isDigit(key, vim.count) ? { vim: { ...vim, count: vim.count * 10 + Number(key) } } : visualMotion(on, key);
}

/**
 * What a key does. `key` is the character typed, or the name of a key that writes none ('escape', 'left', 'ctrl+r').
 * null: the key is the text's own, as in insert mode.
 */
export function vimKey(on: VimOn, key: string): VimStep | null {
  const { mode } = on.vim;
  if (mode === 'insert') {
    if (key !== 'escape') return null;
    return moveTo(on, Math.max(lineStart(on.doc.text, at(on)), at(on) - 1));
  }
  if (mode !== 'normal') return visualKey(on, key);
  if (key === 'escape') return on.vim.pending || on.vim.count ? { vim: done(on.vim) } : null;
  return normalKey(on, key);
}
