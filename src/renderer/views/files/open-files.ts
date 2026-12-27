// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How many files are open, for the number on the Files tab's icon: the ones
// dropped on the sidebar, which main keeps, and the ones with a tab in an
// editor, which the Files view knows (files-view.tsx, openEditorFiles).
import { setTabFigure } from '../sidebar/tab-figures';

/** A file with a tab in an editor, with the project whose Files tab holds it. */
export interface OpenEditorFile {
  filePath: string;
  projectId: string | number | null;
}

/** The same for the same open files, in whatever order. */
export function openFilesSignature(files: readonly OpenEditorFile[]): string {
  return files
    .map((file) => `${file.projectId}\t${file.filePath}`)
    .sort((a, b) => a.localeCompare(b))
    .join('\n');
}

let readEditorFiles = (): readonly OpenEditorFile[] => [];
let dropped: readonly string[] = [];

/** The Files view says how the files open in the editors are read. */
export function followEditorFiles(read: () => readonly OpenEditorFile[]): void {
  readEditorFiles = read;
}

/** Count them again, each once; `paths` are the dropped ones, when they were just heard from main. */
export function countOpenFiles(paths: readonly string[] = dropped): void {
  dropped = paths;
  setTabFigure('files', new Set([...paths, ...readEditorFiles().map((file) => file.filePath)]).size);
}
