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

const own = (id: string, label: string, keys: string, run: () => unknown): PaletteCommand => ({ id: `editor:${id}`, label, group: 'Editor', keys, run });

/** A new file or folder in the folder the explorer has selected, in the root on screen. */
function newEntry(project: FilesProject, kind: 'file' | 'folder'): Promise<void> {
  const root = currentFilesRoot(project);
  return explorerNewEntry(project, root, selectedFolderOf(filesState(project, root)), kind);
}

/** What acts on the file open in the editor, while it is on screen. */
function openFileCommands(project: FilesProject): PaletteCommand[] {
  const panel = projectEditors.get(project.id)?.panel;
  const view = panel?.isShown() ? panel.editorView : null;
  if (!panel || !view) return [];
  const preview = panel.toolbar.previewBtn;
  return [
    own('format', 'Format document', filesKeyHint('⇧⌥F', 'Shift+Alt+F'), () => editor.formatDocument(view)),
    own('go-to-line', 'Go to line…', filesKeyHint('⌃G', 'Ctrl+G'), () => { panel._setPreview(false); editor.openGotoLine(view); }),
    own('go-to-symbol', 'Go to symbol…', filesKeyHint('⇧⌘O', 'Ctrl+Shift+O'), () => { panel._setPreview(false); editor.openSymbolPicker(view); }),
    ...(preview && !preview.hidden ? [own('preview', 'Show or hide the preview', '', () => { panel._togglePreview(); })] : []),
  ];
}

export function editorCommands(project: FilesProject): PaletteCommand[] {
  return [
    own('new-file', 'New file…', '', () => newEntry(project, 'file')),
    own('new-folder', 'New folder…', '', () => newEntry(project, 'folder')),
    ...openFileCommands(project),
  ];
}
