// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The desktop editor's commands, in its words: what changes the text (comments, lines, case, indentation), the cursors,
// and what finds a place or changes how the text is shown. Its menu and the palette list them; many have a key.
import type { TextareaRenderable } from '@opentui/core';
import type { IndentationSetting } from '@axiboard/shared/editor-text';
import type { Dialogs } from '../../ui/contract';
import { plainText } from '../../ui/plain-text';
import { applyDoc, docOf, textIn, withBox, type Doc } from './editor-doc';
import { addCursor, allOccurrences, lineEnds, nextOccurrence, type Range } from './editor-cursors';
import { LANGUAGE_NAMES, commentsOf } from './editor-language';
import { changeCase, convertIndentation, copyLines, deleteDuplicates, deleteLines, joinLines, moveLines, positionOf, sortLines, toggleBlockComment, toggleLineComment, trimTrailing } from './editor-lines';
import { folded, symbolsOf } from './editor-symbols';
import type { Settings } from './use-editor-settings';

export interface EditorCommand {
  readonly id: string;
  readonly title: string;
  readonly keys?: readonly string[];
  readonly run: () => void;
}

interface CommandsOn {
  readonly area: () => TextareaRenderable | null;
  readonly dialogs: Dialogs;
  readonly settings: Settings;
  readonly cursors: { readonly ranges: readonly Range[]; readonly set: (ranges: readonly Range[]) => void };
  /** The line endings in use, and how to change them. */
  readonly eol: string;
  readonly setEol: (eol: string) => void;
  /** Called before the cursor jumps, so that Go Back comes here again. */
  readonly jumping: () => void;
}

/** Runs one change of the text on what is on screen, as one step. */
export function edit(area: TextareaRenderable | null, change: (doc: Doc) => Doc | null): void {
  withBox(area, (box) => {
    const next = change(docOf(box));
    if (next) applyDoc(box, next);
  });
}

const command = (id: string, title: string, run: () => void, ...keys: string[]): EditorCommand => ({ id, title, run, ...(keys.length ? { keys } : {}) });

function comment(on: CommandsOn, block: boolean): void {
  const { line, block: around } = commentsOf(on.settings.language);
  edit(on.area(), (doc) => {
    if (line !== undefined && !block) return toggleLineComment(doc, line);
    if (around) return toggleBlockComment(doc, around);
    on.dialogs.notice(`${on.settings.language} has no comment for this`);
    return null;
  });
}

/** A command that changes the text in one step. */
function changing(on: CommandsOn): (id: string, title: string, run: (doc: Doc) => Doc | null, ...keys: string[]) => EditorCommand {
  return (id, title, run, ...keys) => command(id, title, () => edit(on.area(), run), ...keys);
}

function lineCommands(on: CommandsOn): EditorCommand[] {
  const change = changing(on);
  return [
    // A terminal without the keys of kitty sends ctrl+/ as ctrl+_, as it sends ctrl+-: that byte undoes (ui/text-keys.ts).
    command('comment', 'Toggle Line Comment', () => comment(on, false), 'alt+/', 'ctrl+/'),
    command('block-comment', 'Toggle Block Comment', () => comment(on, true), 'alt+shift+a', 'alt+shift+A'),
    change('move-up', 'Move Line Up', (doc) => moveLines(doc, -1), 'alt+up'),
    change('move-down', 'Move Line Down', (doc) => moveLines(doc, 1), 'alt+down'),
    change('copy-up', 'Copy Line Up', (doc) => copyLines(doc, -1), 'alt+shift+up'),
    change('copy-down', 'Copy Line Down', (doc) => copyLines(doc, 1), 'alt+shift+down'),
    change('delete-line', 'Delete Line', deleteLines, 'alt+k'),
    change('join', 'Join Lines', joinLines, 'alt+j'),
  ];
}

function textCommands(on: CommandsOn): EditorCommand[] {
  const change = changing(on);
  return [
    ...lineCommands(on),
    change('sort-ascending', 'Sort Lines Ascending', (doc) => sortLines(doc, false)),
    change('sort-descending', 'Sort Lines Descending', (doc) => sortLines(doc, true)),
    change('deduplicate', 'Delete Duplicate Lines', deleteDuplicates),
    change('trim', 'Trim Trailing Whitespace', trimTrailing),
    change('uppercase', 'Transform to Uppercase', (doc) => changeCase(doc, 'upper')),
    change('lowercase', 'Transform to Lowercase', (doc) => changeCase(doc, 'lower')),
    change('titlecase', 'Transform to Title Case', (doc) => changeCase(doc, 'title')),
  ];
}

function cursorCommands(on: CommandsOn): EditorCommand[] {
  const put =
    (next: (doc: Doc, ranges: readonly Range[]) => readonly Range[]): (() => void) =>
    () =>
      withBox(on.area(), (box) => on.cursors.set(next(docOf(box), on.cursors.ranges)));
  return [
    command('next-occurrence', 'Add Next Occurrence', put(nextOccurrence), 'ctrl+d'),
    command('all-occurrences', 'Change All Occurrences', put(allOccurrences), 'alt+l'),
    command(
      'cursor-above',
      'Add Cursor Above',
      put((doc, ranges) => addCursor(doc, ranges, -1)),
      'ctrl+alt+up',
    ),
    command(
      'cursor-below',
      'Add Cursor Below',
      put((doc, ranges) => addCursor(doc, ranges, 1)),
      'ctrl+alt+down',
    ),
    command('cursor-line-ends', 'Add Cursors to Line Ends', put(lineEnds), 'alt+i'),
  ];
}

/** The textarea takes no number larger than this; past the end of a text it stops at the end. */
const FARTHEST = 1_000_000_000;

/** Jumps to a line and a column, both from 0. */
function jump(on: CommandsOn, line: number, column = 0): void {
  withBox(on.area(), (box) => {
    on.jumping();
    box.gotoLine(Math.min(line, FARTHEST));
    box.setCursor(Math.min(line, FARTHEST), Math.min(column, FARTHEST));
  });
}

async function goToLine(on: CommandsOn): Promise<void> {
  const typed = await on.dialogs.prompt({ title: 'Go to Line', label: 'line:column, such as 12:4', verb: 'jump' });
  const line = /^\s*(\d+)/.exec(typed ?? '')?.[1];
  const column = /^\s*\d+:(\d+)/.exec(typed ?? '')?.[1] ?? '1';
  if (line !== undefined) jump(on, Math.max(0, Number(line) - 1), Math.max(0, Number(column) - 1));
}

async function goToSymbol(on: CommandsOn): Promise<void> {
  const text = textIn(on.area());
  const symbols = symbolsOf(text, on.settings.language);
  if (!symbols.length) {
    on.dialogs.notice('No symbols in this file');
    return;
  }
  let line = 0;
  withBox(on.area(), (box) => {
    line = positionOf(text, docOf(box).from).line;
  });
  const choices = symbols.map((symbol, at) => ({ id: String(at), title: plainText(symbol.name), detail: plainText([symbol.kind, symbol.container].filter(Boolean).join(' · ')) }));
  const initial = String(
    Math.max(
      0,
      symbols.findLastIndex((symbol) => symbol.line <= line),
    ),
  );
  const picked = await on.dialogs.pick({ title: 'Go to symbol in the file', choices, initial });
  const symbol = picked === null ? undefined : symbols[Number(picked)];
  if (symbol) jump(on, symbol.line);
}

async function foldAll(on: CommandsOn): Promise<void> {
  const choices = folded(textIn(on.area())).map(({ line, text, hidden }) => ({ id: String(line), title: plainText(text), detail: hidden ? `… ${hidden} lines` : '' }));
  const picked = await on.dialogs.pick({ title: 'Fold All: choose a line to unfold there', choices });
  if (picked !== null) jump(on, Number(picked));
}

async function chooseLanguage(on: CommandsOn): Promise<void> {
  const picked = await on.dialogs.pick({ title: 'Select Language Mode', choices: LANGUAGE_NAMES.map((name) => ({ id: name, title: name })), initial: on.settings.language });
  const language = LANGUAGE_NAMES.find((name) => name === picked);
  if (language) on.settings.choose(language);
}

const SIZES = [2, 4, 8];

const INDENTS: readonly { id: string; title: string; to: IndentationSetting }[] = [
  ...SIZES.map((size) => ({ id: `spaces-${size}`, title: `Indent Using Spaces: ${size}`, to: { insertSpaces: true, size } })),
  ...SIZES.map((size) => ({ id: `tabs-${size}`, title: `Indent Using Tabs: ${size}`, to: { insertSpaces: false, size } })),
];

async function chooseIndentation(on: CommandsOn): Promise<void> {
  const { indent } = on.settings;
  const picked = await on.dialogs.pick({
    title: 'Select Indentation',
    choices: [...INDENTS, { id: 'to-spaces', title: 'Convert Indentation to Spaces' }, { id: 'to-tabs', title: 'Convert Indentation to Tabs' }],
    initial: `${indent.insertSpaces ? 'spaces' : 'tabs'}-${indent.size}`,
  });
  const chosen = INDENTS.find(({ id }) => id === picked);
  if (chosen) on.settings.setIndent(chosen.to);
  if (picked !== 'to-spaces' && picked !== 'to-tabs') return;
  const to = { insertSpaces: picked === 'to-spaces', size: indent.size };
  on.settings.setIndent(to);
  edit(on.area(), (doc) => convertIndentation(doc, to));
}

const ENDINGS = [
  { id: '\n', title: 'LF', detail: 'macOS and Linux' },
  { id: '\r\n', title: 'CRLF', detail: 'Windows' },
];

async function chooseEndings(on: CommandsOn): Promise<void> {
  const picked = await on.dialogs.pick({ title: 'Select End of Line Sequence', choices: ENDINGS, initial: on.eol });
  if (picked !== null) on.setEol(picked);
}

function viewCommands(on: CommandsOn): EditorCommand[] {
  const ask =
    (run: (on: CommandsOn) => Promise<void>): (() => void) =>
    () =>
      void run(on);
  return [
    command('go-to-line', 'Go to Line…', ask(goToLine), 'alt+g'),
    command('go-to-symbol', 'Go to Symbol…', ask(goToSymbol), 'alt+s'),
    command('fold-all', 'Fold All', ask(foldAll)),
    command('language', 'Select Language Mode…', ask(chooseLanguage)),
    command('indentation', 'Select Indentation…', ask(chooseIndentation)),
    command('line-endings', 'Select End of Line Sequence…', ask(chooseEndings)),
    command('wrap', on.settings.wrap ? 'Word Wrap: off' : 'Word Wrap: on', on.settings.toggleWrap, 'alt+v'),
    command('vim', on.settings.vim ? 'Vim Mode: off' : 'Vim Mode: on', on.settings.toggleVim),
  ];
}

export const editorCommands = (on: CommandsOn): EditorCommand[] => [...viewCommands(on), ...textCommands(on), ...cursorCommands(on)];
