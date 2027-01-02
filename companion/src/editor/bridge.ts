// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/**
 * The app's side of the file editor's page (scripts/editor-page/page.js):
 * the calls the app makes through injectJavaScript, and the messages the
 * page sends back with postMessage.
 */

import type { CodeEdit } from '@axiboard/shared/remote/dto-code';

/** `cursors`: how many cursors and selections the text has (several with the cursor bar or Cmd+D). */
export type EditorState = { dirty: boolean; canUndo: boolean; canRedo: boolean; cursors: number };

/** What the cursor bar over the keyboard asks of the page (CURSOR_ACTIONS in scripts/editor-page/cursors.js). */
export type CursorAction = 'next' | 'all' | 'above' | 'below' | 'one';

/** The find bar's options (scripts/editor-page/find.js, the shared text-search.js). */
export type FindOptions = { matchCase: boolean; wholeWord: boolean; isRegex: boolean; preserveCase: boolean };

/**
 * What the page found: `current` is the selected match (1-based, 0 when the
 * cursor is not on one), `limited` that the count stopped at the limit,
 * `error` what is wrong with a pattern (or 'read-only'), `replaced` how many
 * Replace All changed.
 */
export type FindResult = { count: number; current: number; limited: boolean; error?: string; replaced?: number };

/** A name in the file: its line and its character from 0 (scripts/editor-page/code.ts). */
export type SymbolAt = { word: string; line: number; character: number };
export type CodeAction = 'menu' | 'definition' | 'usages' | 'implementations' | 'type' | 'supers' | 'rename' | 'symbols' | 'line';
/** A symbol of the file (scripts/editor-page/symbols.ts); `line` from 0. */
export type FileSymbol = { name: string; kind: string; line: number; depth: number };

/** The commands on the lines and the folds (TOOLS in scripts/editor-page/tools.ts). */
export type EditorTool = 'sortAscending' | 'sortDescending' | 'deleteDuplicates' | 'joinLines' | 'trimBlanks' | 'upperCase' | 'lowerCase' | 'titleCase' | 'lineComment' | 'blockComment' | 'foldAll' | 'unfoldAll';
export type Indentation = { insertSpaces: boolean; size: number };
/** Where the cursor is, from 1, and what the file is written with; `vim` is its mode, null without Vim. */
export type EditorPlace = Indentation & { line: number; column: number; selected: number; language: string | null; vim: string | null };
/** How an editor is drawn, and Vim: the names are the computer's settings'. */
export type EditorPrefs = { whitespace: boolean; stickyScroll: boolean; minimap: boolean; vim: boolean; usageHints: boolean };
/** A question of the page to the file's language server, answered with `answer` by its id (scripts/editor-page/live.ts). */
export type LiveQuestion = { id: number; kind: 'completion' | 'signature'; line: number; character: number; trigger?: string };
/** The text to format, and what is selected of it. */
export type ToFormat = Indentation & { text: string; from: number; to: number };

export type EditorMessage =
  | ({ type: 'tools' } & EditorPlace)
  | { type: 'names'; id: number; names: string[] }
  | { type: 'save' }
  | { type: 'format' }
  | ({ type: 'formatting'; id: number } & ToFormat)
  | { type: 'edited'; edit: CodeEdit }
  | ({ type: 'ask' } & LiveQuestion)
  | { type: 'problemHere'; text: string }
  | { type: 'code'; action: CodeAction; at: SymbolAt | null }
  | { type: 'symbols'; id: number; symbols: FileSymbol[] }
  | { type: 'at'; id: number; at: SymbolAt | null }
  | { type: 'ready' }
  | { type: 'loaded' }
  | { type: 'changed' }
  | ({ type: 'state' } & EditorState)
  | { type: 'text'; id: number; text: string }
  | ({ type: 'find' } & FindResult)
  | { type: 'openFind' }
  // The page shows a file whose grammar it does not carry: the app puts the grammar's script in (languageScript).
  | { type: 'needLanguage'; addon: string };

export type EditorCall =
  | 'load'
  | 'setText'
  | 'insertSaid'
  | 'follow'
  | 'setMarksBase'
  | 'tool'
  | 'setIndentation'
  | 'setLanguage'
  | 'setPrefs'
  | 'languageNames'
  | 'setEditable'
  | 'setFontSize'
  | 'setLook'
  | 'revert'
  | 'saved'
  | 'undo'
  | 'redo'
  | 'getText'
  | 'getSelection'
  | 'cursors'
  | 'find'
  | 'findNext'
  | 'replace'
  | 'replaceAll'
  | 'clearFind'
  | 'symbols'
  | 'symbolAt'
  | 'goTo'
  | 'setLive'
  | 'setProblems'
  | 'setUsages'
  | 'sendWhole'
  | 'answer'
  | 'formatting'
  | 'reformat';

/**
 * The script that calls window.ax[fn](...args) in the page. Each argument
 * goes as JSON, with U+2028 and U+2029 escaped (a file's text can hold them,
 * and older engines end a string at them).
 */
export function call(fn: EditorCall, ...args: unknown[]): string {
  const json = args.map((arg) =>
    arg === undefined
      ? 'undefined'
      : JSON.stringify(arg)
          .replace(/\u2028/g, '\\u2028')
          .replace(/\u2029/g, '\\u2029'),
  );
  return `window.ax.${fn}(${json.join(',')});true;`;
}

/** The add-on names of the grammars (scripts/editor-page/grammars.js): lang-<key>, and Vim's. */
const ADDON = /^(?:lang-[a-z]+|vim)$/;

/**
 * The script that puts a grammar in the page: its source (src/editor/editor-languages.generated.ts),
 * then the page told it is there, which colours the file shown with it.
 */
export function languageScript(addon: string, source: string): string {
  return `${source}\n;window.ax.languageReady(${JSON.stringify(addon)});true;`;
}

const CODE_ACTIONS: readonly string[] = ['menu', 'definition', 'usages', 'implementations', 'type', 'supers', 'rename', 'symbols', 'line'];
const isCount = (value: unknown): boolean => Number.isInteger(value) && (value as number) >= 0;

function symbolOf(at: any): SymbolAt | null {
  return at && typeof at.word === 'string' && at.word.length <= 200 && isCount(at.line) && isCount(at.character) ? { word: at.word, line: at.line, character: at.character } : null;
}

/** The messages about names and symbols. */
function codeMessage(message: any): EditorMessage | null {
  if (message.type === 'code') return CODE_ACTIONS.includes(message.action) ? { type: 'code', action: message.action, at: symbolOf(message.at) } : null;
  if (!Number.isInteger(message.id)) return null;
  if (message.type === 'at') return { type: 'at', id: message.id, at: symbolOf(message.at) };
  if (!Array.isArray(message.symbols)) return null;
  return { type: 'symbols', id: message.id, symbols: message.symbols.filter((s: any) => s && typeof s.name === 'string' && typeof s.kind === 'string' && isCount(s.line) && isCount(s.depth)) };
}

const textOrNull = (value: unknown): string | null => (typeof value === 'string' ? value.slice(0, 100) : null);

function toolsMessage({ line, column, selected, insertSpaces, size, language, vim }: any): EditorMessage | null {
  if (![line, column, selected, size].every(isCount) || typeof insertSpaces !== 'boolean') return null;
  return { type: 'tools', line, column, selected, insertSpaces, size, language: textOrNull(language), vim: textOrNull(vim) };
}

/** The messages for the file's language server, and for its formatting. */
function liveMessage(message: any): EditorMessage | null {
  const { type, id, text, from, to, insert, length, kind, line, character, trigger, insertSpaces, size } = message;
  if (type === 'problemHere') return typeof text === 'string' ? { type, text } : null;
  if (type === 'edited') {
    if (typeof text === 'string') return { type, edit: { text } };
    return [from, to, length].every(isCount) && typeof insert === 'string' ? { type, edit: { from, to, insert, length } } : null;
  }
  if (!Number.isInteger(id)) return null;
  if (type === 'ask') return (kind === 'completion' || kind === 'signature') && isCount(line) && isCount(character) ? { type, id, kind, line, character, ...(typeof trigger === 'string' && trigger.length === 1 ? { trigger } : {}) } : null;
  return typeof text === 'string' && [from, to, size].every(isCount) ? { type: 'formatting', id, text, from, to, insertSpaces: insertSpaces === true, size } : null;
}

/** A message from the page, or null for anything that is not one. */
export function parseMessage(data: string): EditorMessage | null {
  let message: any;
  try {
    message = JSON.parse(data);
  } catch {
    return null;
  }
  if (!message || typeof message !== 'object') return null;
  switch (message.type) {
    case 'ready':
    case 'loaded':
    case 'changed':
    case 'openFind':
    case 'save':
    case 'format':
      return { type: message.type };
    case 'formatting':
    case 'edited':
    case 'ask':
    case 'problemHere':
      return liveMessage(message);
    case 'tools':
      return toolsMessage(message);
    case 'names':
      return Number.isInteger(message.id) && Array.isArray(message.names) ? { type: 'names', id: message.id, names: message.names.filter((name: unknown) => typeof name === 'string') } : null;
    case 'find': {
      if (!Number.isInteger(message.count) || message.count < 0 || !Number.isInteger(message.current) || message.current < 0) return null;
      const result: EditorMessage = { type: 'find', count: message.count, current: Math.min(message.current, message.count), limited: message.limited === true };
      if (typeof message.error === 'string') result.error = message.error;
      if (Number.isInteger(message.replaced)) result.replaced = message.replaced;
      return result;
    }
    case 'state':
      if (typeof message.dirty !== 'boolean' || typeof message.canUndo !== 'boolean' || typeof message.canRedo !== 'boolean') return null;
      return { type: 'state', dirty: message.dirty, canUndo: message.canUndo, canRedo: message.canRedo, cursors: Number.isInteger(message.cursors) && message.cursors > 0 ? message.cursors : 1 };
    case 'text':
      if (!Number.isInteger(message.id) || typeof message.text !== 'string') return null;
      return { type: 'text', id: message.id, text: message.text };
    case 'code':
    case 'at':
    case 'symbols':
      return codeMessage(message);
    case 'needLanguage':
      if (typeof message.addon !== 'string' || !ADDON.test(message.addon)) return null;
      return { type: 'needLanguage', addon: message.addon };
    default:
      return null;
  }
}
