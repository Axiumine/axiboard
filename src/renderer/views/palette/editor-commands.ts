// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The command palette's commands of a project's Files tab editor and explorer: a new file or folder where the explorer would make
// it (it asks for the name), and, while a file is open on screen, Format, Go to Line, Go to Symbol and the preview, as their keys
// and the editor's bar do them.
import { editor } from '../../editor/factories';
import type { FilesProject } from '../files-common/paths';
import { filesKeyHint } from '../files-common/keys';
import { currentFilesRoot, explorerNewEntry, filesState, projectEditors, selectedFolderOf } from '../project-files/files-tab';
import type { PaletteCommand } from './palette-commands';
import type { NavigationCommand } from '../../editor/navigation';

const own = (id: string, label: string, keys: string, run: () => unknown): PaletteCommand => ({ id: `editor:${id}`, label, group: 'Editor', keys, run });

/** A new file or folder in the folder the explorer has selected, in the root on screen. */
function newEntry(project: FilesProject, kind: 'file' | 'folder'): Promise<void> {
  const root = currentFilesRoot(project);
  return explorerNewEntry(project, root, selectedFolderOf(filesState(project, root)), kind);
}

/** Where the editor can go from the cursor (editor/navigation.ts): each command, its name and its keys, macOS first. */
const NAVIGATION: [NavigationCommand, string, string, string][] = [
  ['definition', 'Go to definition or usages', 'F12', 'F12'],
  ['usages', 'Find usages', '⇧F12', 'Shift+F12'],
  ['implementation', 'Go to implementation', '⌘F12', 'Ctrl+F12'],
  ['type', 'Go to type declaration', '', ''],
  ['super', 'Go to what it implements', '', ''],
  ['lastEdit', 'Go to the last edit', '⇧⌘⌫', 'Ctrl+Shift+Backspace'],
  ['nextProblem', 'Next problem', 'F8', 'F8'],
  ['previousProblem', 'Previous problem', '⇧F8', 'Shift+F8'],
  ['nextMethod', 'Next method', '⌘K ⌘↓', 'Ctrl+K Ctrl+Down'],
  ['previousMethod', 'Previous method', '⌘K ⌘↑', 'Ctrl+K Ctrl+Up'],
];

/** What acts on the file open in the editor, while it is on screen. */
function openFileCommands(project: FilesProject): PaletteCommand[] {
  const panel = projectEditors.get(project.id)?.panel;
  const view = panel?.isShown() ? panel.editorView : null;
  if (!panel || !view) return [];
  const preview = panel.toolbar.previewBtn;
  return [
    own('format', 'Format document', filesKeyHint('⇧⌥F', 'Shift+Alt+F'), () => editor.formatDocument(view)),
    own('go-to-line', 'Go to line…', filesKeyHint('⌃G', 'Ctrl+G'), () => {
      panel._setPreview(false);
      editor.openGotoLine(view);
    }),
    own('go-to-symbol', 'Go to symbol…', filesKeyHint('⇧⌘O', 'Ctrl+Shift+O'), () => {
      panel._setPreview(false);
      editor.openSymbolPicker(view);
    }),
    ...NAVIGATION.map(([command, label, mac, other]) =>
      own(`navigate-${command}`, label, filesKeyHint(mac, other), () => {
        panel._setPreview(false);
        editor.navigate(view, command);
      }),
    ),
    ...(preview && !preview.hidden
      ? [
          own('preview', 'Show or hide the preview', '', () => {
            panel._togglePreview();
          }),
        ]
      : []),
  ];
}

export function editorCommands(project: FilesProject): PaletteCommand[] {
  return [own('new-file', 'New file…', '', () => newEntry(project, 'file')), own('new-folder', 'New folder…', '', () => newEntry(project, 'folder')), ...openFileCommands(project)];
}
