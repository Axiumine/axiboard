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
import type { GgBody, GgDetailsData, GgFileChange, GgFileHost, GgFileResult, GgKeptFileView, GgOpenFile, GgProject, GgRepo, GgRow, GgState } from './types';
import { editor, editorGlobal } from '../../editor/factories';
import { pageDeps } from './page-deps';
import { present } from '../../../common/present';
import { maybe } from '../../../common/maybe';
import { gitGraphApi, gitGraphDetailsView } from './state';
import { gitGraphDetailsKey } from './inline-scrolls';
import { gitGraphPlainHash } from './render';
import { gitGraphDraw, gitGraphDrawInBody, gitGraphUndraw, gitGraphUndrawInBody } from './root';
import { dropKeptFileView, holdFileViewer, parkFileViewer, releaseFileViewer, releaseFileViewersIn, releaseGoneFileViewers, unparkFileViewer } from './file-viewers';
import { GgDetailsDiffNone, GgDiffHostView, GgFileWindow, GgLoading, gitGraphOpenFileFor } from './details-parts';

const detailsOf = (state: GgState): GgDetailsData | null => state.detailsData;

/** The revisions a file is read at; a null side is the working file, or nothing. */
interface GgFileRevs {
  fromRev: string | null | undefined;
  toRev: string | null | undefined;
}

/** A side of a comparison as git is asked for it: the working tree (Uncommitted Changes) is null. */
const sideRev = (hash: string | undefined): string | null | undefined => (hash === '#uncommitted' ? null : hash);

/** The old side of the record's own change: Uncommitted Changes start from HEAD, as their list of files does. */
function recordFromRev(state: GgState, data: GgDetailsData): string | null | undefined {
  if (data.mode === 'compare') return sideRev(gitGraphPlainHash(data.fromHash));
  if (data.kind === 'uncommitted') return gitGraphDetailsView(state).headHash || 'HEAD';
  return `${gitGraphPlainHash(data.hash)}^`;
}

/** The new side of the record's own change. */
function recordToRev(data: GgDetailsData): string | null | undefined {
  if (data.mode === 'compare') return sideRev(gitGraphPlainHash(data.toHash));
  if (data.kind === 'uncommitted') return null;
  return gitGraphPlainHash(data.hash);
}

/**
 * The revisions the file is read at: `kind` 'diff' is the record's own
 * change, 'working' the record's side against the working file, 'revision'
 * the file as it is at the record's commit (`toRev` only). Null when there is
 * nothing to show ('revision' of the working tree). Git is asked with plain
 * hashes and the HEAD of the record's own repository.
 */
export function gitGraphFileRevs(state: GgState, kind: string): GgFileRevs | null {
  const data: GgDetailsData = detailsOf(state) || {};
  if (kind === 'revision') {
    const rev = gitGraphPlainHash(data.mode === 'single' ? data.hash : data.toHash);
    return rev && rev !== '#uncommitted' ? { fromRev: null, toRev: rev } : null;
  }
  const fromRev = recordFromRev(state, data);
  return { fromRev, toRev: kind === 'working' ? null : recordToRev(data) };
}

/** A file of the open record to open: whose it is, its path and as what (gitGraphFileRevs). */
export interface GgFileTarget {
  repo: GgRepo | null | undefined;
  filePath: string | null | undefined;
  kind?: string;
}

/** The file of the record to open: what the record's list of files says of it, and the revisions it is read at. */
function openFileOf(state: GgState, data: GgDetailsData, { repo, filePath, kind }: { repo: GgRepo; filePath: string; kind: string }, revs: GgFileRevs): GgOpenFile {
  const listed: Partial<GgFileChange> = (data.files || []).find((f) => f.path === filePath) || {};
  const detailsKey = gitGraphDetailsKey(state);
  return {
    key: `${detailsKey}\n${kind}\n${filePath}`,
    detailsKey,
    kind,
    repoPath: repo.path,
    path: filePath,
    oldPath: listed.oldPath || null,
    status: listed.status || null,
    fromRev: revs.fromRev,
    toRev: revs.toRev,
    loading: true,
    result: null,
    error: null,
  };
}

/** What the fetch of a file answered, onto it: its content, or why there is none. */
function takeFileResult(file: GgOpenFile, result: GgFileResult | null | undefined): void {
  file.loading = false;
  if (result && result.ok) file.result = result;
  else file.error = (result && result.error) || 'Could not load the file.';
}

/** Opens `filePath` of the open record under the commit's text, as `kind`. */
export function gitGraphOpenFileIn(project: GgProject, state: GgState, body: GgBody, { repo, filePath, kind = 'diff' }: GgFileTarget): GgOpenFile | null {
  const data = detailsOf(state);
  if (!repo || !filePath || !data || state.detailsLoading) return null;
  const revs = gitGraphFileRevs(state, kind);
  if (!revs) return null;
  const file = openFileOf(state, data, { repo, filePath, kind }, revs);
  state.openFile = file;
  gitGraphNoteFileViewed(project, state, body, filePath);
  pageDeps.gitGraphRenderDetailsPanel(project, state, body);
  void gitGraphFetchFileView(project.id, file).then((result) => {
    takeFileResult(file, result);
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
  return pageDeps.gitGraphCompareFileDiff({ projectId, repoPath: file.repoPath }, { fromRev: file.fromRev, toRev: file.toRev, path: file.path, oldPath: file.oldPath });
}

/** A file at one revision, read-only; with no read-only viewer, as a diff with no change. */
function revisionViewer(host: HTMLElement, path: string, content: string): unknown {
  if (editorGlobal('createReadOnlyViewer')) return editor.createReadOnlyViewer(host, content, path);
  if (editorGlobal('createUnifiedMergeViewer')) return editor.createUnifiedMergeViewer(host, content, content, { filename: path, readOnly: true });
  return null;
}

/** The viewer for `file` in `host`: its diff, or its content read-only. */
export function gitGraphCreateFileViewer(host: HTMLElement, file: GgOpenFile): unknown {
  const result: GgFileResult = file.result || {};
  // A window without the editor bundle has no viewer.
  if (file.kind === 'revision') return revisionViewer(host, file.path, result.content || '');
  if (editorGlobal('createUnifiedMergeViewer')) return editor.createUnifiedMergeViewer(host, result.oldContent || '', result.newContent || '', { filename: file.path, readOnly: true });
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
  if (file.loading) {
    gitGraphDraw(slot, createElement(GgLoading), { keep: true });
    return;
  }
  if (file.error) {
    gitGraphDraw(slot, createElement(GgDetailsDiffNone, { message: file.error }), { keep: true });
    return;
  }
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
  const file = state.openFile;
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
  for (const [el, top, left] of kept.scrolls) {
    el.scrollTop = top;
    el.scrollLeft = left;
  }
  return true;
}

/** The open file in the panel just drawn: the viewer kept from before, or a new one.
 * A panel drawn with keep keeps its slot (and the viewer in it) as it is: nothing to place
 * when the slot already holds this file. */
export function gitGraphPlaceFileView(container: HTMLElement, state: GgState): void {
  const kept = state.keptFileView;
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

/** The commit's short hash, as its row or its record has it, or the start of its hash. */
const shortHashOf = (row: GgRow | undefined, data: GgDetailsData, hash: string | undefined): string => row?.shortHash || data.commit?.shortHash || (hash || '').slice(0, 8);

const subjectOf = (row: GgRow | undefined, data: GgDetailsData): string => data.commit?.subject || row?.subject || '';

/** The commit's short hash and title, for the header of a file's window. */
function fileWindowHeader(state: GgState): { label: string; subject: string } {
  const data: GgDetailsData = detailsOf(state) || {};
  const key = data.mode === 'single' ? data.hash : data.toHash;
  const row = (maybe(state.rows) || []).find((r) => r.hash === key);
  const revision = gitGraphPlainHash(key);
  if (revision === '#uncommitted') return { label: 'Uncommitted', subject: 'Uncommitted Changes' };
  return { label: shortHashOf(row, data, revision), subject: subjectOf(row, data) };
}

/** What a window of its own needs to show `file` (main.js openGitFileWindow): the
 * revisions it is read at, and the commit's short hash and title for its header. */
export function gitGraphFileWindowSpec(
  state: GgState,
  file: GgOpenFile,
): {
  repo: string;
  path: string;
  oldPath: string | null;
  status: string | null;
  kind: string;
  fromRev: string | null | undefined;
  toRev: string | null | undefined;
  label: string;
  subject: string;
} {
  return {
    repo: file.repoPath,
    path: file.path,
    oldPath: file.oldPath,
    status: file.status,
    kind: file.kind,
    fromRev: file.fromRev,
    toRev: file.toRev,
    ...fileWindowHeader(state),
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
  pageDeps.gitGraphRenderDetailsPanel(project, state, body);
}

/** A file in a window of its own (main.js openGitFileWindow, then projects-view.js
 * with PROJECT_WINDOW.file): its commit and path on top, its diff filling the window. */
export function gitGraphRenderFileWindow(
  host: HTMLElement,
  projectId: string,
  spec: {
    kind?: string;
    repo: string;
    path: string;
    oldPath?: string | null;
    status?: string | null;
    fromRev?: string | null;
    toRev?: string | null;
    label?: string;
    subject?: string;
  },
): Promise<GgOpenFile> {
  const file: GgOpenFile = {
    key: 'window',
    kind: spec.kind || 'diff',
    repoPath: spec.repo,
    path: spec.path,
    oldPath: spec.oldPath || null,
    status: spec.status || null,
    fromRev: spec.fromRev || null,
    toRev: spec.toRev || null,
    loading: true,
    result: null,
    error: null,
  };
  gitGraphDraw(host, createElement(GgFileWindow, { file, spec }), { keep: true });
  const slot = present(host.querySelector<HTMLElement>('#gg-file-window-body'), 'body of the file window');
  gitGraphMountFileView(slot, file);
  return gitGraphFetchFileView(projectId, file).then((result) => {
    takeFileResult(file, result);
    if (maybe(slot.isConnected) !== false) gitGraphMountFileView(slot, file);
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
    host = gitGraphDrawInBody(createElement('div', { id: 'gg-diff-host', className: 'gg-diff-host' }, createElement(GgDiffHostView, { onClose: () => gitGraphCloseDiffHost() })));
  }
  return present(host.querySelector<HTMLElement>('.gg-diff-host-content'), 'content of the expanded file');
}

export function gitGraphCloseDiffHost(): void {
  const host = document.getElementById('gg-diff-host');
  if (!host) return;
  releaseFileViewersIn(host);
  gitGraphUndrawInBody(host);
}
