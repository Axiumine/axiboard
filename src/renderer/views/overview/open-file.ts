// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file the Overview opens: on the project's Files tab, in the page's editor.
import { placeOfFile } from '../../../../shared/src/overview/paths';
import type { Action } from '../../../../shared/src/overview/types';
import { ensureProjectEditor, openFileInProjectEditor } from '../project-files/files-tab';
import { selectProjectFile } from '../project-page/project-files';
import { projectEntryPath } from '../viewer/file-actions';
import { showTab, whileHere, type Run } from './action-run';

type ShownFile = { root: string; path: string; prepare?: () => void };

/** The tab alone would go on with the file it has open. */
async function showFile(run: Run, { root, path, prepare }: ShownFile): Promise<boolean> {
  const { project } = run;
  const isHere = await showTab(run, 'files', () => {
    selectProjectFile(project, path, root);
    prepare?.();
  });
  // As a click in the tree: a file with no preview opens in its own program.
  if (isHere) await openFileInProjectEditor(project, path, { allowExternal: true, root });
  return isHere;
}

/** A file of the project's folder or of an attached one: `path` is whole, or from the project's folder. */
export function openFile({ path }: { path: string }, run: Run): Promise<boolean> {
  const { project } = run;
  const file = placeOfFile([project.root, ...(project.folders ?? []).map((folder) => folder.path)], path);
  if (!file) throw new Error('This file is not in a folder of the project.');
  return showFile(run, { root: file.root ?? project.root, path: file.path });
}

/** An empty text in the editor, that makes the file once it is saved. */
function startFile({ id, root }: Run['project'], name: string): void {
  const { tabs } = ensureProjectEditor(id);
  const tab = tabs.add(projectEntryPath(root, name), { projectId: id, root, rel: name });
  if (!tab.loaded) tabs.fill(tab, '', { missing: true });
}

/** One of the project's own files, to write: it may not be there yet. */
export async function writeFile({ name }: Extract<Action, { op: 'write-file' }>, run: Run): Promise<boolean> {
  const { project } = run;
  const folder = await whileHere(run, window.api.listProjectDirectory(project.root, ''));
  const isMissing = !!folder?.ok && !folder.entries.some((entry) => entry.name === name);
  return showFile(run, {
    root: project.root,
    path: name,
    ...(isMissing && {
      prepare: () => {
        startFile(project, name);
      },
    }),
  });
}
