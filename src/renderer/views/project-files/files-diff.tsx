// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor area's own content: the read-only diff shown in place of the editor, and what the
// area says when it has nothing to show.
import { mountIsland, unmountIsland } from '../../app/mount';
import { present } from '../../../common/present';
import { FICONS } from '../files-common/icons';
import type { FilesProject as Project } from '../files-common/paths';
import { DiffShell, EditorMessage } from './FilesParts';
import { env } from './files-env';
import { kept, projectEditors } from './files-store';
import type { ViewLike } from './files-tab-state';

/** The element a React root mounts into, or a viewer is hosted in: bare, with the class the page's CSS knows it by. */
function bareContainer(className: string): HTMLElement {
  const element = document.createElement('div');
  element.className = className;
  return element;
}

/** What the editor area says when it has nothing to show: a React root of its own in a bare pane. */
export function editorMessage(text: string): HTMLElement {
  const pane = bareContainer('ws-editor-empty');
  mountIsland(pane, <EditorMessage text={text} />, { sync: true });
  return pane;
}

interface DiffContent {
  title: string;
  detail?: string;
  oldContent: string;
  newContent: string;
  filename: string;
}

/** A read-only diff in place of the editor, with a bar to close it. */
export function showDiffView(project: Project, { title, detail = '', oldContent, newContent, filename }: DiffContent): void {
  const host = env.projectViewer?.querySelector('#ws-editor');
  if (!host) return;
  closeDiffView({ restore: false });
  const el = bareContainer('ws-diff-view');
  mountIsland(el, <DiffShell icon={FICONS.compare(13)} title={title} detail={detail} closeIcon={env.PICONS.x(12)} same={oldContent === newContent} onClose={() => closeDiffView()} />, { sync: true });
  const body = present(el.querySelector<HTMLElement>('.ws-diff-body'), 'diff body');
  let view: ViewLike | null | undefined = null;
  if (oldContent !== newContent) {
    view = env.createUnifiedMergeViewer(body, oldContent, newContent, { filename, readOnly: true });
  }
  kept.diffView = { projectId: project.id, el, view };
  host.replaceChildren(el);
}

/** The project's editor back where a diff was, or what the area says without one. */
function restoreEditorPane(projectId: string): void {
  const host = env.projectViewer?.querySelector('#ws-editor');
  if (!host) return;
  const ed = projectEditors.get(projectId);
  if (ed?.tabs.tabs.length) host.replaceChildren(ed.host);
  else host.replaceChildren(editorMessage('Pick a file to read or edit it here.'));
}

export function closeDiffView({ restore = true }: { restore?: boolean } = {}): void {
  const diff = kept.diffView;
  if (!diff) return;
  kept.diffView = null;
  try {
    diff.view?.destroy?.();
  } catch {
    /* a viewer that cannot be destroyed goes with its element */
  }
  diff.el.remove();
  unmountIsland(diff.el);
  if (restore) restoreEditorPane(diff.projectId);
}
