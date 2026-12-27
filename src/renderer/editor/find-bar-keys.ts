// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys pressed in a find bar (find.ts, find-bar.ts).
import { close, step, setOption, replaceOne, replaceAll, selectAllMatches, browseHistory } from './find-bar';
import type { BarState } from './find-bar';
import type { FindOption } from './find-types';

/** Insert a new line at the caret of a textarea, as Ctrl+Enter does in VS Code's find. */
function insertNewline(textarea: HTMLTextAreaElement) {
  const { selectionStart: start, selectionEnd: end, value } = textarea;
  textarea.value = value.slice(0, start) + '\n' + value.slice(end);
  textarea.selectionStart = textarea.selectionEnd = start + 1;
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
}

function caretOnFirstLine(textarea: HTMLTextAreaElement) {
  return !textarea.value.slice(0, textarea.selectionStart).includes('\n');
}
function caretOnLastLine(textarea: HTMLTextAreaElement) {
  return !textarea.value.slice(textarea.selectionEnd).includes('\n');
}

/** The options Alt (on macOS, Option+Command) and a letter switch. */
const OPTION_KEYS: Partial<Record<string, FindOption>> = {
  KeyC: 'matchCase',
  KeyW: 'wholeWord',
  KeyR: 'isRegex',
  KeyL: 'inSelection',
  KeyP: 'preserveCase',
};

/** Whether the target has this option: not every text has a selection to search in, or can be replaced. */
function hasOption(s: BarState, option: FindOption): boolean {
  if (option === 'inSelection') return !!s.target.scopeFromSelection();
  if (option === 'preserveCase') return s.target.canReplace();
  return true;
}

const modKey = (s: BarState, e: KeyboardEvent) => (s.mac ? e.metaKey : e.ctrlKey);

function optionKey(s: BarState, e: KeyboardEvent): boolean {
  const optKey = s.mac ? e.altKey && e.metaKey && !e.ctrlKey : e.altKey && !e.ctrlKey && !e.metaKey;
  const option = optKey ? OPTION_KEYS[e.code] : undefined;
  if (!option || !hasOption(s, option)) return false;
  setOption(s, option);
  e.preventDefault();
  return true;
}

function isGotoLineKey(e: KeyboardEvent): boolean {
  return e.key === 'g' && e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
}

function isSaveKey(s: BarState, e: KeyboardEvent): boolean {
  return e.key === 's' && modKey(s, e) && !e.shiftKey && !e.altKey;
}

/** F3, and on macOS Cmd+G. */
function isNextMatchKey(s: BarState, e: KeyboardEvent): boolean {
  if (e.key === 'F3') return true;
  return s.mac && e.metaKey && !e.ctrlKey && !e.altKey && e.code === 'KeyG';
}

/** Go to line, save, the next and previous match: the editor's keys, from the bar. */
function editorKey(s: BarState, e: KeyboardEvent): boolean {
  if (isGotoLineKey(e)) s.target.gotoLine();
  else if (isSaveKey(s, e)) s.target.save();
  else if (isNextMatchKey(s, e)) step(s, e.shiftKey ? -1 : 1);
  else return false;
  e.preventDefault();
  return true;
}

/** ⌥⌘F on macOS, Ctrl+H elsewhere. */
function isReplaceKey(s: BarState, e: KeyboardEvent): boolean {
  return s.mac ? (e.key === 'f' || e.code === 'KeyF') && e.metaKey && e.altKey : e.key === 'h' && e.ctrlKey && !e.altKey;
}

function openReplace(s: BarState): void {
  if (s.target.canReplace()) {
    s.showReplace(true);
    s.replaceInput.focus();
    s.replaceInput.select();
  } else if (s.onReplaceInSource) s.onReplaceInSource();
}

/** Replace and find again, pressed in the bar. */
function barShortcut(s: BarState, e: KeyboardEvent): boolean {
  if (isReplaceKey(s, e)) openReplace(s);
  else if (e.key === 'f' && modKey(s, e) && !e.altKey) {
    s.input.focus();
    s.input.select();
  } else return false;
  e.preventDefault();
  return true;
}

/** Enter in the replace field: all with Cmd (macOS) or Ctrl+Alt, else one. */
function replaceEnter(s: BarState, e: KeyboardEvent): void {
  if (s.mac ? e.metaKey : e.ctrlKey && e.altKey) replaceAll(s);
  else if (!e.shiftKey && !e.altKey) replaceOne(s);
}

/** Enter in a field: Ctrl+Enter is a new line; only it puts one in. */
function enterKey(s: BarState, e: KeyboardEvent, field: HTMLTextAreaElement): void {
  if (e.ctrlKey && !e.altKey && !e.metaKey) insertNewline(field);
  else if (field === s.replaceInput) replaceEnter(s, e);
  else if (e.altKey) selectAllMatches(s);
  else step(s, e.shiftKey ? -1 : 1);
  e.preventDefault();
}

function historyKey(s: BarState, e: KeyboardEvent, field: HTMLTextAreaElement, direction: number): void {
  if (browseHistory(s, field, field === s.input ? 'find' : 'replace', direction)) e.preventDefault();
}

/** A key in one of the bar's fields. */
function fieldKey(s: BarState, e: KeyboardEvent, field: HTMLTextAreaElement): void {
  if (e.key === 'Enter') enterKey(s, e, field);
  else if (e.key === 'ArrowUp' && !e.shiftKey && caretOnFirstLine(field)) historyKey(s, e, field, -1);
  else if (e.key === 'ArrowDown' && !e.shiftKey && caretOnLastLine(field)) historyKey(s, e, field, 1);
}

export function onKey(s: BarState, e: KeyboardEvent): void {
  const field = [s.input, s.replaceInput].find((box) => box === e.target) ?? null;
  if (e.key === 'Escape') {
    close(s);
    e.preventDefault();
    e.stopPropagation();
    return;
  }
  if (optionKey(s, e) || editorKey(s, e) || barShortcut(s, e)) return;
  if (field) fieldKey(s, e, field);
}
