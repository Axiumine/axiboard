// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The file open in a Git Graph record (project-git-graph-view.js, lines 2523-2754):
// `state.openFile` belongs to the record it was opened from (`detailsKey`):
// opening another record, or closing this one, closes it. Its content is
// fetched once and kept on it (`result`), so Expand and drawing the panel
// again need no second fetch. The viewers themselves (createUnifiedMergeViewer,
// createReadOnlyViewer of the editor bundle) are the editor's, called when
// needed; this file only places them, keeps them across a repaint of the panel
// and mounts them in the file window.
import { createElement } from 'react';
import type { GgBody, GgProject, GgRepo, GgState } from './types';
import { editor, editorGlobal } from '../../editor/factories';
import { pageDeps } from './page-deps';
import { gitGraphApi, gitGraphDetailsView } from './state';
import { gitGraphDetailsKey } from './paint';
import { gitGraphPlainHash } from './render';
import { gitGraphDraw, gitGraphDrawInBody, gitGraphUndraw, gitGraphUndrawInBody } from './root';
import { dropKeptFileView, holdFileViewer, parkFileViewer, releaseFileViewer, releaseFileViewersIn, releaseGoneFileViewers, unparkFileViewer } from './file-viewers';
import {
  GgDetailsDiffNone, GgDiffHost, GgFileWindow, GgLoading, gitGraphOpenFileFor, gitGraphRenderDetailsPanel,
  type GgDetailsData, type GgFileChange,
} from './details';

/** What the file's two sides (or its content) come back as. */
export interface GgFileResult {
  ok?: boolean;
  error?: string;
  content?: string;
  oldContent?: string;
  newContent?: string;
  [key: string]: unknown;
}

/** A file open in a record, or in a window of its own. */
export interface GgOpenFile {
  key: string;
  detailsKey?: string | null;
  kind: string;
  repoPath: string;
  path: string;
  oldPath: string | null;
  status: string | null;
  fromRev: string | null;
  toRev: string | null;
  loading: boolean;
  result: GgFileResult | null;
  error: string | null;
}

/** The slot a viewer lives in, with what the panel remembers of it. */
interface GgFileHost extends HTMLElement {
  ggFileKey?: string;
  ggMounted?: boolean;
}

/** The viewer of a file taken out of the panel while it is drawn again. */
interface GgKeptFileView {
  host: GgFileHost;
  key: string;
  scrolls: [HTMLElement, number, number][];
}

type Viewer = unknown;

const detailsOf = (state: GgState): GgDetailsData | null => state.detailsData as GgDetailsData | null;

/**
 * The revisions the file is read at: `kind` 'diff' is the record's own
 * change, 'working' the record's side against the working file, 'revision'
 * the file as it is at the record's commit (`toRev` only). Uncommitted
 * Changes start from HEAD, as their list of files does. Null when there is
 * nothing to show ('revision' of the working tree).
 */
export function gitGraphFileRevs(state: GgState, kind: string): { fromRev: string | null; toRev: string | null } | null {
  const data: GgDetailsData = detailsOf(state) || {};
  // git is asked with plain hashes and the HEAD of the record's own repository.
  const plain = gitGraphPlainHash as (key: unknown) => string;
  if (kind === 'revision') {
    const rev = data.mode === 'single' ? plain(data.hash) : plain(data.toHash);
    return rev && rev !== '#uncommitted' ? { fromRev: null, toRev: rev } : null;
  }
  const fromRev = data.mode === 'compare'
    ? (plain(data.fromHash) === '#uncommitted' ? null : plain(data.fromHash))
    : (data.kind === 'uncommitted' ? ((gitGraphDetailsView(state) as { headHash?: string | null }).headHash || 'HEAD') : `${plain(data.hash)}^`);
  let toRev: string | null = null;
  if (kind !== 'working') {
    toRev = data.mode === 'compare'
      ? (plain(data.toHash) === '#uncommitted' ? null : plain(data.toHash))
      : (data.kind === 'uncommitted' ? null : plain(data.hash));
  }
  return { fromRev, toRev };
}

/** Opens `filePath` of the open record under the commit's text, as `kind` (gitGraphFileRevs). */
export function gitGraphOpenFileIn(project: GgProject, state: GgState, body: GgBody, repo: GgRepo | null | undefined, filePath: string | null | undefined, kind = 'diff'): GgOpenFile | null {
  const data = detailsOf(state);
  if (!repo || !filePath || !data || state.detailsLoading) return null;
  const revs = gitGraphFileRevs(state, kind);
  if (!revs) return null;
  const listed: Partial<GgFileChange> = (data.files || []).find(f => f.path === filePath) || {};
  const detailsKey = gitGraphDetailsKey(state);
  const file: GgOpenFile = {
    key: `${detailsKey}\n${kind}\n${filePath}`, detailsKey, kind, repoPath: repo.path,
    path: filePath, oldPath: listed.oldPath || null, status: listed.status || null,
    fromRev: revs.fromRev, toRev: revs.toRev,
    loading: true, result: null, error: null,
  };
  state.openFile = file as unknown as Record<string, unknown>;
  gitGraphNoteFileViewed(project, state, body, filePath);
  gitGraphRenderDetailsPanel(project, state, body);
  gitGraphFetchFileView(project.id, file).then((result) => {
    file.loading = false;
    if (result && result.ok) file.result = result;
    else file.error = (result && result.error) || 'Could not load the file.';
    if ((state.openFile as unknown) !== file || !body.isConnected) return;
    const host = body.querySelector<HTMLElement>('#gg-inline-diff-body');
    if (host) gitGraphMountFileView(host, file);
  });
  return file;
}

/** The content of `file`: both sides of its diff (a renamed file's old side under
 * its old path, gitGraphCompareFileDiff), or the file at its revision. */
export function gitGraphFetchFileView(projectId: string, file: GgOpenFile): Promise<GgFileResult | null | undefined> {
  if (file.kind === 'revision') return pageDeps.gitGraphCompareCall('getGitGraphFileAtRevision', projectId, file.repoPath, file.toRev, file.path);
  return pageDeps.gitGraphCompareFileDiff({ projectId, repoPath: file.repoPath }, file.fromRev, file.toRev, file.path, file.oldPath);
}

/** The viewer for `file` in `host`: its diff, or its content read-only. */
export function gitGraphCreateFileViewer(host: HTMLElement, file: GgOpenFile): Viewer {
  const result: GgFileResult = file.result || {};
  // A window without the editor bundle has no viewer.
  if (file.kind === 'revision') {
    if (editorGlobal('createReadOnlyViewer')) return editor.createReadOnlyViewer(host, result.content || '', file.path);
    if (editorGlobal('createUnifiedMergeViewer')) return editor.createUnifiedMergeViewer(host, result.content || '', result.content || '', file.path, { readOnly: true });
    return null;
  }
  if (editorGlobal('createUnifiedMergeViewer')) return editor.createUnifiedMergeViewer(host, result.oldContent || '', result.newContent || '', file.path, { readOnly: true });
  return null;
}

/** `file` drawn into the panel's slot: loading, its error, or its viewer. */
export function gitGraphMountFileView(host: HTMLElement, file: GgOpenFile): void {
  const slot = host as GgFileHost;
  const hadViewer = !!slot.ggMounted;
  slot.ggFileKey = file.key;
  slot.ggMounted = false;
  // The viewer this slot held, and any whose slot went with an earlier draw, are destroyed, not just dropped.
  releaseFileViewer(slot);
  releaseGoneFileViewers();
  // The slot of a panel drawn with keep stays the same element across draws and files:
  // what the last viewer put in it goes before the next draw of the slot.
  if (hadViewer && typeof slot.replaceChildren === 'function') slot.replaceChildren();
  if (file.loading) { gitGraphDraw(slot, createElement(GgLoading), { keep: true }); return; }
  if (file.error) { gitGraphDraw(slot, createElement(GgDetailsDiffNone, { message: file.error }), { keep: true }); return; }
  // The viewer fills an empty slot (CodeMirror hosts stay imperative).
  gitGraphUndraw(slot);
  slot.replaceChildren();
  holdFileViewer(slot, gitGraphCreateFileViewer(slot, file));
  slot.ggMounted = true;
}

/** Before the panel is drawn again (a folder folded, Tree/List, the working
 * tree reloaded): the open file's viewer is taken out of `root`, to go back in
 * its place as it was, scrolled and folded, instead of being built again. */
export function gitGraphKeepFileView(root: HTMLElement | null | undefined, state: GgState): void {
  if (state.keptFileView || !root || typeof root.querySelector !== 'function') return;
  const file = state.openFile as GgOpenFile | null;
  const host = file ? root.querySelector<GgFileHost>('#gg-inline-diff-body') : null;
  if (!file || !host || !host.ggMounted || host.ggFileKey !== file.key) return;
  const scrolls = [...host.querySelectorAll<HTMLElement>('.cm-scroller')].map((el): [HTMLElement, number, number] => [el, el.scrollTop, el.scrollLeft]);
  host.remove();
  parkFileViewer(host);
  state.keptFileView = { host, key: file.key, scrolls } satisfies GgKeptFileView;
}

/** The details panel drops the viewer kept out of it when the record has no open file (file-viewers.ts). */
export { dropKeptFileView };

/** The viewer kept from before back in the panel, at its scroll, when it is the open file's. False when it is not. */
function placeKeptFileView(slot: HTMLElement, kept: GgKeptFileView | null, file: GgOpenFile): boolean {
  if (!kept || kept.key !== file.key || typeof slot.replaceWith !== 'function') return false;
  slot.replaceWith(kept.host);
  unparkFileViewer(kept.host);
  for (const [el, top, left] of kept.scrolls) { el.scrollTop = top; el.scrollLeft = left; }
  return true;
}

/** The open file in the panel just drawn: the viewer kept from before, or a new one.
 * A panel drawn with keep keeps its slot (and the viewer in it) as it is: nothing to place
 * when the slot already holds this file. */
export function gitGraphPlaceFileView(container: HTMLElement, state: GgState): void {
  const kept = state.keptFileView as GgKeptFileView | null;
  state.keptFileView = null;
  const file = gitGraphOpenFileFor(state);
  const slot = file ? container.querySelector<HTMLElement>('#gg-inline-diff-body') : null;
  if (file && slot && placeKeptFileView(slot, kept, file)) return;
  // The viewer kept from before is not for this slot: it goes.
  if (kept) releaseFileViewer(kept.host);
  if (!file || !slot) return;
  if (!kept && (slot as GgFileHost).ggFileKey === file.key) return;
  gitGraphMountFileView(slot, file);
}

/** Expand: the open file over the window, as a file opened before this panel did. */
export function gitGraphExpandOpenFile(state: GgState): boolean {
  const file = gitGraphOpenFileFor(state);
  if (!file || file.loading || file.error) return false;
  const host = gitGraphEnsureDiffHost();
  releaseFileViewer(host);
  host.replaceChildren();
  holdFileViewer(host, gitGraphCreateFileViewer(host, file));
  return true;
}

/** What a window of its own needs to show `file` (main.js openGitFileWindow): the
 * revisions it is read at, and the commit's short hash and title for its header. */
export function gitGraphFileWindowSpec(state: GgState, file: GgOpenFile): {
  repo: string; path: string; oldPath: string | null; status: string | null; kind: string;
  fromRev: string | null; toRev: string | null; label: string; subject: string;
} {
  const data: GgDetailsData = detailsOf(state) || {};
  const key = data.mode === 'single' ? data.hash : data.toHash;
  const row = (state.rows || []).find(r => r.hash === key);
  const hash = gitGraphPlainHash(key) as string;
  const uncommitted = hash === '#uncommitted';
  const label = uncommitted ? 'Uncommitted' : ((row && row.shortHash) || (data.commit && (data.commit as { shortHash?: string }).shortHash) || String(hash || '').slice(0, 8));
  const subject = uncommitted ? 'Uncommitted Changes' : ((data.commit && data.commit.subject) || (row && row.subject) || '');
  return {
    repo: file.repoPath, path: file.path, oldPath: file.oldPath, status: file.status,
    kind: file.kind, fromRev: file.fromRev, toRev: file.toRev, label, subject,
  };
}

/** The open file in a window of its own, which can stay above the others (its pin). */
export function gitGraphOpenFileWindow(project: GgProject, state: GgState): ReturnType<typeof gitGraphFileWindowSpec> | null {
  const file = gitGraphOpenFileFor(state);
  if (!file) return null;
  const spec = gitGraphFileWindowSpec(state, file);
  void gitGraphApi('openGitFileWindow', project.id, file.repoPath, spec);
  return spec;
}

/** × on the open file: the record shows the commit's text alone again. */
export function gitGraphCloseOpenFile(project: GgProject, state: GgState, body: GgBody): void {
  state.openFile = null;
  dropKeptFileView(state);
  gitGraphRenderDetailsPanel(project, state, body);
}

/** A file in a window of its own (main.js openGitFileWindow, then projects-view.js
 * with PROJECT_WINDOW.file): its commit and path on top, its diff filling the window. */
export function gitGraphRenderFileWindow(host: HTMLElement, projectId: string, spec: {
  kind?: string; repo: string; path: string; oldPath?: string | null; status?: string | null;
  fromRev?: string | null; toRev?: string | null; label?: string; subject?: string;
}): Promise<GgOpenFile> {
  const file: GgOpenFile = {
    key: 'window', kind: spec.kind || 'diff', repoPath: spec.repo, path: spec.path,
    oldPath: spec.oldPath || null, status: spec.status || null,
    fromRev: spec.fromRev || null, toRev: spec.toRev || null,
    loading: true, result: null, error: null,
  };
  gitGraphDraw(host, createElement(GgFileWindow, { file, spec }), { keep: true });
  const slot = host.querySelector<HTMLElement>('#gg-file-window-body') as HTMLElement;
  gitGraphMountFileView(slot, file);
  return gitGraphFetchFileView(projectId, file).then((result) => {
    file.loading = false;
    if (result && result.ok) file.result = result;
    else file.error = (result && result.error) || 'Could not load the file.';
    if (slot.isConnected !== false) gitGraphMountFileView(slot, file);
    return file;
  });
}

/** Records the "eye" last-viewed marker and auto-un-bolds the file
 * if a Code Review is active on the open commit/comparison — shared
 * by every way a file's content can be viewed (diff, at-revision, or the
 * plain working-tree open). */
export function gitGraphNoteFileViewed(project: GgProject, state: GgState, body: GgBody, filePath: string): void {
  state.lastViewedFilePath = filePath;
  pageDeps.gitGraphMarkFileReviewedIfActive(project, state, body, filePath);
}

/** Returns the *content* element for the diff/file overlay — the close
 * button lives on its permanent sibling, so callers are free to empty this
 * div on every open without wiping the close affordance out. The overlay is
 * drawn at the end of the body (gitGraphDrawInBody) with the button and the
 * content div; the viewer that fills the content div is CodeMirror's, as
 * before. */
export function gitGraphEnsureDiffHost(): HTMLElement {
  let host = document.getElementById('gg-diff-host');
  if (!host) {
    // Its close button is a handler of the component.
    host = gitGraphDrawInBody(createElement('div', { id: 'gg-diff-host', className: 'gg-diff-host' }, createElement(GgDiffHost)));
  }
  return host.querySelector('.gg-diff-host-content') as HTMLElement;
}

export function gitGraphCloseDiffHost(): void {
  const host = document.getElementById('gg-diff-host');
  if (!host) return;
  releaseFileViewersIn(host);
  gitGraphUndrawInBody(host);
}
