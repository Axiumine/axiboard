// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Moving through the source, as WebStorm does it, on the keys VS Code gives the
// rest of the editor: usages, implementations, the type and what a symbol
// implements (go-to.ts), the last edits, the next problem and the next method.
// Go to Definition, Back and Forward are lsp-hook.ts's.
import { cursorMatchingBracket } from '@codemirror/commands';
import { nextDiagnostic, previousDiagnostic } from '@codemirror/lint';
import type { Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { editorContext } from './prefs';
import { goToRelated } from './go-to';
import type { Relation } from './go-to';
import { goToScreenBottom, goToScreenTop, nextMethod, previousMethod } from './jumps';
import { goToDefinition, languageServerSupport, linkOf } from './lsp-hook';
import { openPlace } from './places';
import { definitionLink } from './definition-link';
import { usageHints } from './usage-hints';

const MAX_EDITS = 50;

/** A command that goes to what is tied to the symbol at the cursor; not taken in an editor with no file. */
const related =
  (relation: Relation) =>
  (view: EditorView): boolean => {
    if (!view.state.facet(editorContext).file) return false;
    void goToRelated(view, relation, linkOf(view)?.connection);
    return true;
  };

const findUsages = related('usages');
const goToImplementation = related('implementations');
const goToTypeDeclaration = related('type');
const goToSuper = related('supers');

/** Each edit's place goes on the host's list, one for each line. */
const rememberEdits = EditorView.updateListener.of((update) => {
  const { file, hooks } = update.state.facet(editorContext);
  const edits = hooks?.edits;
  if (!file || !edits || !update.docChanged || !update.transactions.some((tr) => ['input', 'delete', 'move', 'undo', 'redo'].some((event) => tr.isUserEvent(event)))) return;
  const { head } = update.state.selection.main;
  const line = update.state.doc.lineAt(head);
  const last = edits.at(-1);
  if (last?.filePath === file && last.line === line.number) edits.pop();
  edits.push({ filePath: file, line: line.number, column: head - line.from + 1 });
  if (edits.length > MAX_EDITS) edits.shift();
});

/** To the place last edited, in any file of the host; there already, to the one before. */
function goToLastEdit(view: EditorView): boolean {
  const { file, hooks } = view.state.facet(editorContext);
  const edits = hooks?.edits;
  if (!edits) return false;
  const line = view.state.doc.lineAt(view.state.selection.main.head).number;
  const last = edits.at(-1);
  // The one we are at goes to the end of the round, so that the next press goes on.
  if (last && last.filePath === file && last.line === line) edits.unshift(...edits.splice(-1));
  const place = edits.at(-1);
  if (!place) return false;
  void openPlace(view, { file: place.filePath, line: place.line - 1, character: place.column - 1 });
  return true;
}

const navigationKeys = keymap.of([
  { key: 'Mod-b', run: goToDefinition, preventDefault: true },
  { key: 'Shift-F12', run: findUsages, preventDefault: true },
  { key: 'Alt-F7', run: findUsages, preventDefault: true },
  { key: 'Mod-F12', run: goToImplementation, preventDefault: true },
  { key: 'Mod-Alt-b', run: goToImplementation, preventDefault: true },
  { key: 'F8', run: nextDiagnostic, shift: previousDiagnostic, preventDefault: true },
  { key: 'Mod-Shift-Backspace', run: goToLastEdit, preventDefault: true },
  { key: 'Mod-k Mod-q', run: goToLastEdit, preventDefault: true },
  { key: 'Mod-k Mod-ArrowDown', run: nextMethod, preventDefault: true },
  { key: 'Mod-k Mod-ArrowUp', run: previousMethod, preventDefault: true },
  { key: 'Mod-Shift-m', run: cursorMatchingBracket, preventDefault: true },
  { key: 'Mod-PageUp', run: goToScreenTop, preventDefault: true },
  { key: 'Mod-PageDown', run: goToScreenBottom, preventDefault: true },
]);

/** What an editor needs to move through the source, its language server included. */
function navigationSupport(): Extension {
  return [languageServerSupport(), navigationKeys, rememberEdits, definitionLink, usageHints((view, relation) => related(relation)(view))];
}

/** The commands by name, for the command palette. */
const COMMANDS = {
  definition: goToDefinition,
  usages: findUsages,
  implementation: goToImplementation,
  type: goToTypeDeclaration,
  super: goToSuper,
  lastEdit: goToLastEdit,
  nextProblem: nextDiagnostic,
  previousProblem: previousDiagnostic,
  nextMethod,
  previousMethod,
};
type NavigationCommand = keyof typeof COMMANDS;

/** Run one of them in `view`, with the focus in it. */
function navigate(view: EditorView, command: NavigationCommand): boolean {
  view.focus();
  return COMMANDS[command](view);
}

export { navigationSupport, navigate, findUsages, goToImplementation, goToTypeDeclaration, goToSuper, goToLastEdit };
export type { NavigationCommand };
