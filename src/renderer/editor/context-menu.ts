// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor's right-click menu, as VS Code's: going to a symbol or a line,
// finding, every occurrence, the clipboard, and (in an editable editor)
// comments, the commands on lines and on case; folding everything; and the
// editor's preferences (minimap, sticky scroll, whitespace, Vim). A right-click outside the selection moves the cursor
// there first.
import { EditorView } from '@codemirror/view';
import { EditorSelection } from '@codemirror/state';
import { toggleComment, toggleBlockComment } from '@codemirror/commands';
import { foldAll, unfoldAll } from '@codemirror/language';
import { canAsk, openAskDialog } from '../views/agent-profiles/ask-dialog';
import { showEditorMenu } from './menu';
import type { MenuItem } from './menu';
import { openSearch, openGotoLine } from './find';
import { openSymbolPicker } from './symbols';
import { selectAllOccurrences } from './cursors';
import { sortLinesAscending, sortLinesDescending, deleteDuplicateLines, trimTrailingWhitespace, joinLines, upperCase, lowerCase, toTitleCase } from './text-commands';
import { PREFS, readPref, togglePref, editorContext } from './prefs';
import { goToDefinition, renameSymbol, linkOf } from './lsp-hook';
import { findUsages, goToImplementation, goToSuper, goToTypeDeclaration } from './navigation';
import { formatDocument, formatSelection } from './format';
import { optionalApi } from '../state/optional-api';

/** The preferences at the foot of the menu, with a tick when on, in this order. */
const MENU_PREFS = ['minimap', 'stickyScroll', 'whitespace', 'usageHints', 'vim'];

const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/** A key as the menu shows it: ⌘⇧O on macOS, Ctrl+Shift+O elsewhere. */
function keyHint(mac: string, other: string): string {
  return isMac() ? mac : other;
}

function selectedText(view: EditorView): string {
  const { state } = view;
  return state.selection.ranges
    .filter((r) => !r.empty)
    .map((r) => state.sliceDoc(r.from, r.to))
    .join(state.lineBreak);
}

async function writeClipboard(text: string) {
  const api = optionalApi();
  if (typeof api?.writeClipboard === 'function') return api.writeClipboard(text);
  return navigator.clipboard.writeText(text);
}

async function paste(view: EditorView) {
  let text: string;
  try {
    text = await navigator.clipboard.readText();
  } catch {
    return;
  }
  if (!text) return;
  view.dispatch(view.state.replaceSelection(text), { userEvent: 'input.paste', scrollIntoView: true });
  view.focus();
}

function cut(view: EditorView) {
  const text = selectedText(view);
  if (!text) return;
  void writeClipboard(text);
  view.dispatch(view.state.replaceSelection(''), { userEvent: 'delete.cut', scrollIntoView: true });
  view.focus();
}

/** The preferences the menu switches, the ones this editor has. */
function prefItems(): MenuItem[] {
  return MENU_PREFS.flatMap((name) => {
    const pref = PREFS.get(name);
    return pref ? [{ label: pref.label, checked: readPref(name), run: () => togglePref(name) }] : [];
  });
}

/** What is tied to the symbol at the cursor, for a file on disk. */
function symbolItems(view: EditorView, editable: boolean): MenuItem[] {
  if (!view.state.facet(editorContext).file) return [];
  const connection = linkOf(view)?.connection;
  return [
    { label: 'Go to Definition', hint: 'F12', run: () => goToDefinition(view) },
    { label: 'Find Usages', hint: keyHint('⇧F12', 'Shift+F12'), run: () => findUsages(view) },
    { label: 'Go to Implementation', hint: keyHint('⌘F12', 'Ctrl+F12'), run: () => goToImplementation(view) },
    connection ? { label: 'Go to Type Declaration', run: () => goToTypeDeclaration(view) } : null,
    { label: 'Go to What It Implements', run: () => goToSuper(view) },
    editable && connection?.canRename() ? { label: 'Rename Symbol', hint: 'F2', run: () => renameSymbol(view) } : null,
  ];
}

/** What changes the text, offered in an editable editor. */
function editingItems(view: EditorView, run: (command: (view: EditorView) => unknown) => () => void): MenuItem[] {
  return [
    { sep: true },
    { label: 'Format Document', hint: keyHint('⇧⌥F', 'Shift+Alt+F'), run: () => formatDocument(view) },
    { label: 'Format Selection', hint: keyHint('⌘K ⌘F', 'Ctrl+K Ctrl+F'), run: () => formatSelection(view) },
    { sep: true },
    { label: 'Toggle Line Comment', hint: keyHint('⌘/', 'Ctrl+/'), run: run(toggleComment) },
    { label: 'Toggle Block Comment', hint: keyHint('⇧⌥A', 'Shift+Alt+A'), run: run(toggleBlockComment) },
    { sep: true },
    { label: 'Sort Lines Ascending', run: run(sortLinesAscending) },
    { label: 'Sort Lines Descending', run: run(sortLinesDescending) },
    { label: 'Delete Duplicate Lines', run: run(deleteDuplicateLines) },
    { label: 'Join Lines', hint: isMac() ? '⌃J' : '', run: run(joinLines) },
    { label: 'Trim Trailing Whitespace', hint: keyHint('⌘K ⌘X', 'Ctrl+K Ctrl+X'), run: run(trimTrailingWhitespace) },
    { sep: true },
    { label: 'Transform to Uppercase', run: run(upperCase) },
    { label: 'Transform to Lowercase', run: run(lowerCase) },
    { label: 'Transform to Title Case', run: run(toTitleCase) },
  ];
}

/** Ask an agent about the selected text. */
function askItems(view: EditorView, hasSelection: boolean): MenuItem[] {
  if (!hasSelection || !canAsk()) return [];
  const filePath = view.state.facet(editorContext).file;
  return [{ sep: true }, { label: 'Ask an agent…', run: () => openAskDialog({ selection: selectedText(view), ...(filePath && { filePath }) }) }];
}

function menuItems(view: EditorView): MenuItem[] {
  const editable = view.state.facet(EditorView.editable) && !view.state.readOnly;
  const hasSelection = view.state.selection.ranges.some((r) => !r.empty);
  const run = (command: (view: EditorView) => unknown) => () => {
    command(view);
    view.focus();
  };
  const items: MenuItem[] = [
    ...symbolItems(view, editable),
    { label: 'Go to Symbol…', hint: keyHint('⇧⌘O', 'Ctrl+Shift+O'), run: () => openSymbolPicker(view) },
    { label: 'Go to Line…', hint: 'Ctrl+G', run: () => openGotoLine(view) },
    { sep: true },
    { label: 'Find', hint: keyHint('⌘F', 'Ctrl+F'), run: () => openSearch(view) },
    editable ? { label: 'Replace', hint: keyHint('⌥⌘F', 'Ctrl+H'), run: () => openSearch(view, { replace: true }) } : null,
    { label: 'Change All Occurrences', hint: keyHint('⇧⌘L', 'Ctrl+Shift+L'), run: run(selectAllOccurrences) },
    { sep: true },
    editable ? { label: 'Cut', hint: keyHint('⌘X', 'Ctrl+X'), disabled: !hasSelection, run: () => cut(view) } : null,
    {
      label: 'Copy',
      hint: keyHint('⌘C', 'Ctrl+C'),
      disabled: !hasSelection,
      run: () => {
        void writeClipboard(selectedText(view));
        view.focus();
      },
    },
    editable ? { label: 'Paste', hint: keyHint('⌘V', 'Ctrl+V'), run: () => paste(view) } : null,
    ...askItems(view, hasSelection),
  ];
  if (editable) items.push(...editingItems(view, run));
  items.push({ sep: true }, { label: 'Fold All', hint: keyHint('⌘K ⌘0', 'Ctrl+K Ctrl+0'), run: run(foldAll) }, { label: 'Unfold All', hint: keyHint('⌘K ⌘J', 'Ctrl+K Ctrl+J'), run: run(unfoldAll) }, { sep: true }, ...prefItems());
  return items;
}

const editorContextMenu = EditorView.domEventHandlers({
  contextmenu(event, view) {
    event.preventDefault();
    const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
    if (pos !== null && !view.state.selection.ranges.some((r) => r.from <= pos && pos <= r.to)) {
      view.dispatch({ selection: EditorSelection.cursor(pos) });
    }
    view.focus();
    showEditorMenu(menuItems(view), { x: event.clientX, y: event.clientY });
    return true;
  },
});

export { editorContextMenu, menuItems };
