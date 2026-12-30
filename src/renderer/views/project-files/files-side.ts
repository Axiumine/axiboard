// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Open to the Side": a file in a second editor beside the first. Like a tab's, its DOM moves
// between renders rather than being rebuilt.
import { present } from '../../../common/present';
import { alertOnTarget } from '../../ui/overlay-target';
import type { FilesProject as Project } from '../files-common/paths';
import type { EditorTabPanel } from '../viewer/editor-tabs';
import { openUnsupportedFile, projectEntryPath } from '../viewer/file-actions';
import { readForEditor, saveProjectEditorFile } from './files-editors';
import { env } from './files-env';
import { kept } from './files-store';
import type { SideEditor } from './files-tab-state';

export function ensureSideEditor(): SideEditor {
  if (kept.sideEditor) return kept.sideEditor;
  const host = document.createElement('div');
  host.className = 'ws-editor-panel';
  const panel = new env.ViewerPanel(host, {
    copyPath: true,
    copyContent: true,
    language: 'auto',
    storageKey: 'markdownPreviewMode',
    previewByDefault: true,
    onSave: (filePath, content, options) => saveProjectEditorFile(kept.sideEditor, filePath, content, options),
    onClose: () => {
      closeSideEditor();
    },
    openLinked: (filePath, at) => openSideEditorLink(present(kept.sideEditor, 'side editor'), filePath, at),
  });
  kept.sideEditor = { host, panel, projectId: null, root: null, rel: null };
  return kept.sideEditor;
}

export function closeSideEditor({ discard = false }: { discard?: boolean } = {}): void {
  const side = kept.sideEditor;
  if (!side) return;
  side.panel.destroy({ discard });
  side.projectId = side.root = side.rel = null;
  const pane = env.projectViewer?.querySelector<HTMLElement>('#ws-editor-side');
  if (pane) {
    pane.replaceChildren();
    pane.hidden = true;
  }
  env.projectViewer?.querySelector('.ws-editor-area')?.classList.remove('has-side');
}

/** A path inside a folder, from the folder and with '/' between its parts; null outside it. */
function relativeUnder(root: string, filePath: string): string | null {
  const sep = root.includes('\\') && !root.includes('/') ? '\\' : '/';
  return filePath.startsWith(root + sep)
    ? filePath
        .slice(root.length + 1)
        .split(sep)
        .join('/')
    : null;
}

/** A link in the side editor: a file of its folder opens there, any other in a window of its own. */
export async function openSideEditorLink(side: SideEditor, filePath: string, { line, column }: { line?: number | undefined; column?: number | undefined } = {}): Promise<void> {
  const project = env.selectedProject();
  const root = side.root;
  const rel = root ? relativeUnder(root, filePath) : null;
  if (!project || project.id !== side.projectId || !root || rel === null) {
    env.openFileInWindow(filePath);
    return;
  }
  await openFileToSide(project, root, rel);
  if (side.panel.filePath === filePath && line) side.panel.goToLocation(line, column);
}

/** The file read into the side editor, unless the user keeps what is there or it cannot be shown. */
async function readIntoSide(side: SideEditor, project: Project, root: string, rel: string): Promise<boolean> {
  const filePath = projectEntryPath(root, rel);
  if (side.panel.filePath && !(await side.panel.confirmLeave())) return false;
  const result = await readForEditor(project, root, rel);
  if (result?.code === 'PREVIEW_UNAVAILABLE') {
    await openUnsupportedFile(result, filePath, root);
    return false;
  }
  if (!result?.ok) {
    alertOnTarget(result?.error || 'Could not open the file.');
    return false;
  }
  side.projectId = project.id;
  side.root = root;
  side.rel = rel;
  const viewer: EditorTabPanel = side.panel; // open() takes what was read, whatever its kind
  viewer.open(env.pathBasename(rel), result.filePath || filePath, result.content, result);
  return true;
}

function showsFile(side: SideEditor, projectId: string, root: string, rel: string): boolean {
  return side.projectId === projectId && side.root === root && side.rel === rel && side.panel.filePath === projectEntryPath(root, rel);
}

/** "Open to the Side": the file in a second editor beside the first. */
export async function openFileToSide(project: Project, root: string, rel: string): Promise<void> {
  const area = env.projectViewer?.querySelector('.ws-editor-area');
  const pane = env.projectViewer?.querySelector<HTMLElement>('#ws-editor-side');
  if (!area || !pane) return;
  const side = ensureSideEditor();
  if (!showsFile(side, project.id, root, rel) && !(await readIntoSide(side, project, root, rel))) return;
  pane.hidden = false;
  pane.replaceChildren(side.host);
  area.classList.add('has-side');
}
