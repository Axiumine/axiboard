// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the container of the Files tab's tree hears: a right click and the keys on
// its empty part, and files or folders dragged from outside the app, which are
// moved into the folder they are dropped on (a file's folder, or the tree's root).
import { elementOf, nodeOf } from '../../ui/event-target';
import { parentRelative } from '../files-common/paths';
import type { Clip, DirEntry } from './files-tab-state';

/** A file to paste: where it is now, and whether it is copied or moved. */
export type PasteSource = Pick<Clip, 'mode' | 'root' | 'rel'>;

export interface FileListActions {
  /** A right click on the empty part of the tree. */
  menu(at: { x: number; y: number }): void;
  /** A key pressed with the tree itself in focus. */
  key(event: KeyboardEvent): void;
  /** Paste `source` into `folder` (null: the tree's root). */
  paste(folder: DirEntry | null, source: PasteSource): Promise<void>;
}

/** What a drag from outside the app carries; null for a drag with no files. */
function fileDrag({ dataTransfer }: DragEvent): DataTransfer | null {
  return dataTransfer && Array.from(dataTransfer.types).includes('Files') ? dataTransfer : null;
}

/** The folder a drop on `target` goes into, relative to the tree's root ('' for the root). */
function folderAt(target: EventTarget | null): string {
  const row = elementOf(target)?.closest('.ws-file-row');
  const rel = row?.getAttribute('data-rel') || '';
  return row?.classList.contains('is-dir') ? rel : parentRelative(rel);
}

/** Outline the folder a drop would go into; null takes the outline away. */
function markDrop(list: HTMLElement, folder: string | null): void {
  list.querySelectorAll('.ws-file-row.is-drop').forEach((row) => row.classList.remove('is-drop'));
  list.classList.toggle('is-drop', folder === '');
  if (folder) list.querySelector(`.ws-file-row[data-rel="${CSS.escape(folder)}"]`)?.classList.add('is-drop');
}

/** A dropped path as a Cut of its name in its folder. */
function cutFrom(filePath: string): PasteSource {
  // A backslash separates folders on Windows only: elsewhere it is part of a name.
  const windows = window.api.platform === 'win32';
  const at = Math.max(filePath.lastIndexOf('/'), windows ? filePath.lastIndexOf('\\') : -1) + 1;
  return { mode: 'cut', root: filePath.slice(0, at), rel: filePath.slice(at) };
}

function droppedPaths(data: DataTransfer): string[] {
  return Array.from(data.files)
    .map((file) => {
      try {
        return window.api.getPathForFile(file);
      } catch {
        return '';
      }
    })
    .filter(Boolean);
}

async function moveDropped(paths: string[], folder: string, actions: FileListActions): Promise<void> {
  const into = folder ? { name: folder, relativePath: folder, type: 'directory' } : null;
  // One after the other: each one redraws the tree, and says why it could not move.
  for (const filePath of paths) await actions.paste(into, cutFrom(filePath));
}

function bindDrop(list: HTMLElement, actions: FileListActions): void {
  const over = (event: DragEvent): void => {
    const data = fileDrag(event);
    if (!data) return;
    event.preventDefault();
    // Never 'move': the program the files come from could then delete them itself,
    // also when the move here was refused. The app moves them.
    data.dropEffect = 'copy';
    markDrop(list, folderAt(event.target));
  };
  list.addEventListener('dragenter', over);
  list.addEventListener('dragover', over);
  list.addEventListener('dragleave', (event) => {
    if (!list.contains(nodeOf(event.relatedTarget))) markDrop(list, null);
  });
  list.addEventListener('drop', (event) => {
    const data = fileDrag(event);
    if (!data) return;
    event.preventDefault();
    event.stopPropagation();
    markDrop(list, null);
    void moveDropped(droppedPaths(data), folderAt(event.target), actions);
  });
}

export function bindFileList(list: HTMLElement, actions: FileListActions): void {
  list.addEventListener('contextmenu', (event) => {
    if (elementOf(event.target)?.closest('.ws-file-row')) return;
    event.preventDefault();
    actions.menu({ x: event.clientX, y: event.clientY });
  });
  list.addEventListener('keydown', (event) => {
    if (event.target === list) actions.key(event);
  });
  bindDrop(list, actions);
}
