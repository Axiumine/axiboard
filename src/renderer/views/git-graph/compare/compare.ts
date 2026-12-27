// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Compare of 2 to 4 commits ticked in the Git History, step by step: from the
// oldest to the newest, A→B, B→C, C→D. With two commits it is the comparison
// the History already makes. The commits come from the checkboxes of the
// History (project-git-graph-view.js); the comparison opens in a popup over
// the window, or in a window of its own (main.js openGitCompareWindow, then
// projects-view.js with PROJECT_WINDOW.compare).
//
// On top, a table of the files: one column per step, with the file's status
// and its lines added and removed in that step. Under it, the file picked in
// the table, one diff per step side by side.
//
// Uses the page's helpers, looked up when called (page-deps.ts, page-api.ts): window.api,
// createUnifiedMergeViewer (codemirror-bundle.js), buildGitChangeTree and
// gitTreeRows (project-git-view.js, the files as a tree), and from
// git-graph-render.js gitGraphFileStatusGlyph, gitGraphDiffStatHtml and
// gitGraphIcon (tests can do without them).
//
// What the view shows is React (CompareView.tsx, CompareTable.tsx), drawn as
// live roots of the elements that held it (root.tsx); the components handle
// their own events through the props this file gives them. The comparison may
// be shown outside the tab (a window of its own), so nothing is read from the
// tab's draw context: the handlers are props.
import { createElement } from 'react';
import { CompareTable } from './CompareTable';
import type { TableRow, TableStep } from './CompareTable';
import { CompareDiffColumns, CompareView, gitGraphSetCompareSummary } from './CompareView';
import { gitGraphDrawComparePopup, gitGraphUndrawComparePopup } from './ComparePopup';
import { gitGraphDraw, gitGraphNotify, gitGraphUndraw } from '../root';
import { holdFileViewer, releaseFileViewersIn } from '../file-viewers';
import { editor, editorGlobal } from '../../../editor/factories';
import { pageDeps } from '../page-deps';
import { pageApi } from '../shared/page-api';
import { listenOnBothWindows } from '../../sidebar/owner-document';
import { present } from '../../../../common/present';
import { fieldsIn } from '../../../../common/unknown-values';

export const GG_COMPARE_MAX = 4;
export const GG_UNCOMMITTED_HASH = '#uncommitted';

/** A row of the History (what the ticked hashes are looked up in). */
export interface CompareHistoryRow {
  hash: string;
  shortHash?: string;
  kind?: string;
  stashIndex?: number | null;
  stashRef?: string;
  subject?: string;
}

/** What a comparison shows and asks for: the repository, each commit's key, name and title (oldest first). */
export interface CompareSpec {
  projectId?: unknown;
  repoPath?: unknown;
  hashes: string[];
  labels?: string[];
  subjects?: string[];
}

export interface CompareStep { from: string; to: string }

/** A file as the desktop reports it in one step. */
export interface CompareFile {
  path: string;
  oldPath?: string;
  status?: string;
  insertions?: number;
  deletions?: number;
  [key: string]: unknown;
}

export interface MatrixRow { path: string; cells: (CompareFile | null)[] }

export interface CompareDisplay { fileView?: string; collapsed?: Set<string> }

interface FolderItem { kind: 'folder'; depth: number; name: string; key: string; count: number; collapsed: boolean }
interface FileItem { kind: 'file'; depth: number; name: string; row: MatrixRow }
export type DisplayItem = FolderItem | FileItem;

/** What one comparison loaded and where the user is in it. */
export interface CompareViewState {
  stepFiles: CompareFile[][] | null;
  error: string | null;
  selectedPath: string | null;
  fileView: string;
  collapsed: Set<string>;
}

export interface CompareViewOptions {
  fresh?: boolean;
  onClose?: () => void;
  onOpenWindow?: () => void;
}

interface CompareResult {
  ok?: boolean;
  error?: string;
  files?: CompareFile[];
  oldContent?: string;
  newContent?: string;
  content?: string;
  [key: string]: unknown;
}

interface SelectAllState {
  rows?: CompareHistoryRow[];
  findOpen?: boolean;
  findQuery?: string;
  findMatches?: number[];
}

// What a comparison loaded, by the commits it compares: the popup opened
// again, or the window drawn again, shows it at once and on the same file.
export const gitGraphCompareCache = new Map<string, CompareViewState>();

/** The ticked commits still loaded, from the oldest to the newest: the rows
 * run from the newest, so the oldest has the highest index. Uncommitted
 * Changes is the first row, so it always comes last. */
export function gitGraphCompareOrder(rows: readonly CompareHistoryRow[] | null | undefined, hashes: Iterable<string> | null | undefined): string[] {
  const index = new Map((rows || []).map((row, i) => [row.hash, i] as const));
  return [...new Set(hashes || [])].filter(hash => index.has(hash)).sort((a, b) => Number(index.get(b)) - Number(index.get(a)));
}

/** Each commit with the next one: [A, B, C] → A→B, B→C. */
export function gitGraphCompareSteps(ordered: readonly string[] | null | undefined): CompareStep[] {
  const steps: CompareStep[] = [];
  let from: string | undefined;
  for (const to of ordered || []) {
    if (from !== undefined) steps.push({ from, to });
    from = to;
  }
  return steps;
}

/** What the desktop is asked for a step: the working tree is `null`. */
export function gitGraphCompareStepArgs(step: CompareStep): [string, string | null] {
  return [step.from, step.to === GG_UNCOMMITTED_HASH ? null : step.to];
}

/** Every file changed in at least one step, by path, with what it was in each step (null: unchanged there). */
export function gitGraphCompareMatrix(stepFiles: readonly (readonly CompareFile[] | null)[] | null | undefined): MatrixRow[] {
  const byPath = new Map<string, (CompareFile | null)[]>();
  const perStep = stepFiles || [];
  perStep.forEach((files, step) => {
    for (const file of files || []) {
      const cells = byPath.get(file.path) || new Array<CompareFile | null>(perStep.length).fill(null);
      byPath.set(file.path, cells);
      cells[step] = file;
    }
  });
  return [...byPath].sort(([a], [b]) => a.localeCompare(b)).map(([path, cells]) => ({ path, cells }));
}

/** What Select all ticks: the commits found while the search is open with results, otherwise every loaded one. */
export function gitGraphSelectAllHashes(state: SelectAllState): string[] {
  const rows = state.rows || [];
  const found = state.findMatches || [];
  if (state.findOpen && state.findQuery && found.length) {
    return found.flatMap(index => (rows[index] && rows[index].hash) || []);
  }
  return rows.map(row => row.hash);
}

/** The hash git knows, from a row's key (the History of several repositories names its rows "<tag>:<hash>") or a plain hash. */
export function gitGraphCmpPlain(hash: string): string {
  return pageDeps.gitGraphPlainHash(hash);
}

/** A commit as the comparison names it. */
export function gitGraphCompareLabel(rows: readonly CompareHistoryRow[] | null | undefined, hash: string): string {
  const plain = gitGraphCmpPlain(hash);
  if (plain === GG_UNCOMMITTED_HASH) return 'Uncommitted';
  const row = (rows || []).find(r => r.hash === hash);
  if (row && row.kind === 'stash' && row.stashIndex != null) return row.stashRef ?? `stash@{${row.stashIndex}}`;
  return (row && row.shortHash) || String(plain).slice(0, 8);
}

/** A commit's title, so the commits compared are told apart by more than a hash. */
export function gitGraphCompareSubject(rows: readonly CompareHistoryRow[] | null | undefined, hash: string): string {
  if (gitGraphCmpPlain(hash) === GG_UNCOMMITTED_HASH) return 'Uncommitted Changes';
  const row = (rows || []).find(r => r.hash === hash);
  return (row && row.subject) || '';
}

/** What the comparison of `hashes` (oldest first) shows and asks for: the repository, each commit's name and title. The hashes are the rows' (keys, with several repositories shown); the spec carries the plain ones, as git is asked for them. */
export function gitGraphCompareSpecFor(projectId: unknown, repoPath: unknown, rows: readonly CompareHistoryRow[], hashes: readonly string[]): CompareSpec {
  return {
    projectId, repoPath, hashes: hashes.map(gitGraphCmpPlain),
    labels: hashes.map(hash => gitGraphCompareLabel(rows, hash)),
    subjects: hashes.map(hash => gitGraphCompareSubject(rows, hash)),
  };
}

// --- The view: popup or window ---

export function gitGraphCompareCall(name: string, ...args: unknown[]): Promise<CompareResult> {
  const api = pageApi();
  if (!api || !isCompareCall(api[name])) {
    return Promise.resolve({ error: `${name} is not available` });
  }
  return Promise.resolve(api[name](...args))
    .catch((err: unknown): CompareResult => ({ error: String(fieldsIn(err).message || err) }));
}

/** A member of window.api as the comparison calls it: by name, answering with the fields of CompareResult. */
const isCompareCall = (member: unknown): member is (...args: unknown[]) => CompareResult | Promise<CompareResult> => typeof member === 'function';

export function gitGraphCompareKey(spec: CompareSpec): string {
  return JSON.stringify([spec.projectId, spec.repoPath, spec.hashes]);
}

export function gitGraphCompareName(spec: CompareSpec, hash: string): string {
  return (spec.labels || [])[spec.hashes.indexOf(hash)] || gitGraphCompareLabel([], hash);
}

export function gitGraphCompareStepLabel(spec: CompareSpec, step: CompareStep): string {
  return `${gitGraphCompareName(spec, step.from)} → ${gitGraphCompareName(spec, step.to)}`;
}

/** A step with the commits' titles, for its tooltip. */
export function gitGraphCompareStepTitle(spec: CompareSpec, step: CompareStep): string {
  const named = (hash: string): string => {
    const subject = (spec.subjects || [])[spec.hashes.indexOf(hash)];
    return subject ? `${gitGraphCompareName(spec, hash)} ${subject}` : gitGraphCompareName(spec, hash);
  };
  return `${named(step.from)} → ${named(step.to)}`;
}

/** The title of the comparison: each commit's name and title, oldest first. */
export function gitGraphCompareTitleCommits(spec: CompareSpec): { name: string; subject: string }[] {
  return (spec.hashes || []).map((hash, i) => ({
    name: gitGraphCompareName(spec, hash),
    subject: (spec.subjects || [])[i] || '',
  }));
}

/** The table's rows in the order shown: as a tree of folders (the default), or a flat list of paths. */
export function gitGraphCompareDisplayRows(matrix: readonly MatrixRow[], fileView: string | undefined, collapsed?: Set<string>): DisplayItem[] {
  if (fileView === 'list') return matrix.map(row => ({ kind: 'file' as const, depth: 0, name: row.path, row }));
  const tree = pageDeps.buildGitChangeTree([...matrix]);
  return pageDeps.gitTreeRows(tree, collapsed || new Set(), '').map(item => (item.kind === 'folder'
    ? item
    : { kind: 'file' as const, depth: item.depth, name: item.name, row: item.change }));
}

/** What the table is made of: the steps, and each file's cell in every one. */
export interface CompareTableData { steps: readonly CompareStep[]; matrix: readonly MatrixRow[] }

/** The table: one row per file (under its folders, in the tree), one column per step (the props of CompareTable). */
export function gitGraphCompareTableModel(spec: CompareSpec, { steps, matrix }: CompareTableData, selectedPath: string | null | undefined, display: CompareDisplay = {}): { steps: TableStep[]; rows: TableRow[] } {
  const items = gitGraphCompareDisplayRows(matrix, display.fileView || 'tree', display.collapsed);
  const rows: TableRow[] = items.map((item): TableRow => {
    if (item.kind === 'folder') {
      return { key: item.key, kind: 'folder', depth: item.depth || 0, name: item.name, colSpan: steps.length + 1, count: item.count, collapsed: item.collapsed };
    }
    const row = item.row;
    const renamed = row.cells.find(cell => cell && cell.oldPath && cell.oldPath !== row.path);
    const title = renamed ? `${renamed.oldPath} → ${row.path}` : row.path;
    const slash = row.path.lastIndexOf('/');
    return {
      key: row.path, kind: 'file', depth: item.depth || 0, name: item.name, path: row.path, title,
      list: display.fileView === 'list',
      dir: slash >= 0 ? row.path.slice(0, slash + 1) : '', base: row.path.slice(slash + 1),
      selected: row.path === selectedPath,
      cells: row.cells,
    };
  });
  return {
    steps: steps.map(step => ({ title: gitGraphCompareStepTitle(spec, step), label: gitGraphCompareStepLabel(spec, step) })),
    rows,
  };
}

/** The first file the table shows, in its order. */
export function gitGraphCompareFirstPath(matrix: readonly MatrixRow[], display: CompareDisplay): string | null {
  const first = gitGraphCompareDisplayRows(matrix, display.fileView || 'tree', display.collapsed).find(item => item.kind === 'file') as FileItem | undefined;
  return first ? first.row.path : (matrix[0] && matrix[0].path) || null;
}

/** What CompareView's × and window button call: the ones `opts` gives, undefined for the others. */
const viewHandlers = ({ onClose, onOpenWindow }: CompareViewOptions) => ({ ...(onClose && { onClose: () => onClose() }), ...(onOpenWindow && { onOpenWindow: () => onOpenWindow() }) });

/** The table's element, which CompareView draws. */
const tableOf = (host: HTMLElement): HTMLElement => present(host.querySelector<HTMLElement>('#gg-cmp-table'), 'table of the comparison');

/** The comparison of `spec` ({ projectId, repoPath, hashes oldest first, labels }) drawn into `host`.
 * opts.onClose: the × (popup only); opts.onOpenWindow: the button for a window of its own (not in that window). */
export function gitGraphRenderCompareView(host: HTMLElement, spec: CompareSpec, opts: CompareViewOptions = {}): CompareViewState {
  const steps = gitGraphCompareSteps(spec.hashes);
  const key = gitGraphCompareKey(spec);
  const view: CompareViewState = gitGraphCompareCache.get(key) || { stepFiles: null, error: null, selectedPath: null, fileView: 'tree', collapsed: new Set() };
  gitGraphCompareCache.set(key, view);
  // A comparison opened again starts in the Tree, as every one does; drawn again (the window), it keeps its view.
  if (opts.fresh) { view.fileView = 'tree'; view.collapsed = new Set(); }
  // The view is a new generation at each call (no keep): it is the whole
  // comparison, and the table and the diffs are roots of their own inside it.
  gitGraphSetCompareSummary(view, null);
  const drawn: DrawnCompare = { host, spec, steps, view };
  gitGraphDraw(host, createElement(CompareView, {
    inPopup: !!opts.onClose, commits: gitGraphCompareTitleCommits(spec), stepCount: steps.length,
    hasWindowButton: !!opts.onOpenWindow, hasCloseButton: !!opts.onClose,
    ...viewHandlers(opts),
    view,
    onView: (fileView: string) => {
      if (view.fileView === fileView) return;
      view.fileView = fileView;
      gitGraphNotify(view, 'fileView');
      if (view.stepFiles) paintCompareTable(drawn);
    },
  }));

  if (view.stepFiles) { paintCompare(drawn); return view; }
  loadCompare(drawn, key);
  return view;
}

/** A comparison on screen: where it is drawn, what it compares and where the user is in it. */
interface DrawnCompare { host: HTMLElement; spec: CompareSpec; steps: readonly CompareStep[]; view: CompareViewState }

/** The table alone, where it was scrolled to: folding a folder, picking a
 * file or switching Tree/List leaves the diffs below as they are. */
function paintCompareTable(drawn: DrawnCompare): void {
  const { host, spec, steps, view } = drawn;
  const tableHost = tableOf(host);
  const matrix = gitGraphCompareMatrix(view.stepFiles);
  const scrollTop = tableHost.scrollTop;
  gitGraphDraw(tableHost, createElement(CompareTable, {
    ...gitGraphCompareTableModel(spec, { steps, matrix }, view.selectedPath, view),
    onFolder: (folder: string) => {
      if (view.collapsed.has(folder)) view.collapsed.delete(folder); else view.collapsed.add(folder);
      paintCompareTable(drawn);
    },
    onRow: (path: string) => {
      view.selectedPath = path;
      paintCompareTable(drawn);
      gitGraphRenderCompareDiffs(host, spec, steps, matrix.find(row => row.path === view.selectedPath));
    },
  }), { keep: true });
  tableHost.scrollTop = scrollTop;
}

/** The loaded comparison: the summary, the table and the diffs of the picked file (the first, when none is). */
function paintCompare(drawn: DrawnCompare): void {
  const { host, spec, steps, view } = drawn;
  if (!host.isConnected) return;
  const tableHost = tableOf(host);
  if (view.error) { gitGraphDraw(tableHost, createElement('div', { className: 'gg-error-state' }, view.error), { keep: true }); return; }
  const matrix = gitGraphCompareMatrix(view.stepFiles);
  gitGraphSetCompareSummary(view, `${matrix.length} file${matrix.length === 1 ? '' : 's'} changed across ${steps.length} step${steps.length === 1 ? '' : 's'}`);
  if (!matrix.length) { gitGraphDraw(tableHost, createElement('div', { className: 'gg-empty-row' }, 'No files changed between these commits.'), { keep: true }); return; }
  if (!view.selectedPath || !matrix.some(row => row.path === view.selectedPath)) view.selectedPath = gitGraphCompareFirstPath(matrix, view);
  paintCompareTable(drawn);
  const selectedRow = tableHost.querySelector('.gg-cmp-row-selected');
  if (selectedRow && selectedRow.scrollIntoView) selectedRow.scrollIntoView({ block: 'nearest' });
  gitGraphRenderCompareDiffs(host, spec, steps, matrix.find(row => row.path === view.selectedPath));
}

/** The files of every step, then the comparison drawn with them (or with git's error). */
function loadCompare(drawn: DrawnCompare, key: string): void {
  const { spec, steps, view } = drawn;
  Promise.all(steps.map(step => gitGraphCompareCall('getGitGraphCompareDetail', spec.projectId, spec.repoPath, ...gitGraphCompareStepArgs(step))))
    .then((results) => {
      const failed = results.find(result => !result || !result.ok);
      if (failed) view.error = (failed && failed.error) || 'Could not compare these commits.';
      else view.stepFiles = results.map(result => result.files || []);
      // A failure is not kept: opening the comparison again tries again.
      if (failed) gitGraphCompareCache.delete(key);
      paintCompare(drawn);
    });
}

/** One column per step for the picked file: its diff in that step, or a note that it did not change there. */
export function gitGraphRenderCompareDiffs(host: HTMLElement, spec: CompareSpec, steps: readonly CompareStep[], row: MatrixRow | undefined): void {
  const diffs = host.querySelector('#gg-cmp-diffs');
  if (!diffs) return;
  if (!row) { gitGraphDraw(diffs, null); return; }
  // Not kept: the columns hold CodeMirror viewers, which a pick makes anew.
  gitGraphDraw(diffs, createElement(CompareDiffColumns, {
    columns: steps.map((step, i) => ({ label: gitGraphCompareStepLabel(spec, step), file: row.cells[i] })),
  }));
  const bodies = diffs.querySelectorAll<HTMLElement>('.gg-cmp-diff-body');
  steps.forEach((step, i) => {
    const cell = row.cells[i];
    const content = bodies[i];
    if (!cell) return;
    const [fromRev, toRev] = gitGraphCompareStepArgs(step);
    gitGraphCompareFileDiff(spec, { fromRev, toRev, path: row.path, oldPath: cell.oldPath }).then((result) => {
      if (!content.isConnected) return;
      if (!result || !result.ok) {
        gitGraphDraw(content, createElement('div', { className: 'gg-cmp-diff-none' }, (result && result.error) || 'Could not load the diff.'), { keep: true });
        return;
      }
      // The viewer is CodeMirror's: it fills the (now empty) body itself.
      gitGraphDraw(content, null, { keep: true });
      if (editorGlobal('createUnifiedMergeViewer')) holdFileViewer(content, editor.createUnifiedMergeViewer(content, result.oldContent || '', result.newContent || '', { filename: row.path, readOnly: true }));
    });
  });
}

/** The two sides of a file to read: the revisions, its path and the one it was renamed from. */
export interface CompareFileSides { fromRev: string; toRev: string | null; path: string; oldPath: string | null | undefined }

/** Both sides of a file in a step. A file renamed in the step is read under its old path on the old side. */
export function gitGraphCompareFileDiff(spec: CompareSpec, { fromRev, toRev, path, oldPath }: CompareFileSides): Promise<CompareResult> {
  const diff = gitGraphCompareCall('getGitGraphFileDiffBetween', spec.projectId, spec.repoPath, fromRev, toRev, path);
  if (!oldPath || oldPath === path) return diff;
  const before = gitGraphCompareCall('getGitGraphFileAtRevision', spec.projectId, spec.repoPath, fromRev, oldPath);
  return Promise.all([diff, before]).then(([result, old]) => (result && result.ok && old && old.ok ? { ...result, oldContent: old.content || '' } : result));
}

// --- The popup ---

type Overlay = HTMLElement & { ggStopKey?: () => void };

export function gitGraphCloseComparePopup(): void {
  if (typeof document === 'undefined') return;
  const overlay: Overlay | null = document.getElementById('gg-cmp-overlay');
  if (!overlay) return;
  overlay.ggStopKey?.();
  const panel = overlay.querySelector<HTMLElement>('.gg-cmp-popup');
  releaseFileViewersIn(overlay);
  gitGraphUndraw(panel);
  gitGraphUndrawComparePopup(overlay);
}

/** The comparison over the window: Esc, the × or a click beside it closes it. */
export function gitGraphShowComparePopup(spec: CompareSpec): void {
  gitGraphCloseComparePopup();
  // A press on the overlay itself, beside the panel, closes it (the overlay's own handler).
  const { overlay, panel } = gitGraphDrawComparePopup(gitGraphCloseComparePopup);
  const popup: Overlay = overlay;
  // Before the History's own Esc (which closes the open record): the popup goes first.
  popup.ggStopKey = listenOnBothWindows('document', 'keydown', (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || document.getElementById('gg-diff-host')) return;
    e.preventDefault();
    e.stopPropagation();
    gitGraphCloseComparePopup();
  }, { capture: true });
  gitGraphRenderCompareView(panel, spec, {
    fresh: true,
    onClose: gitGraphCloseComparePopup,
    onOpenWindow: () => {
      void gitGraphCompareCall('openGitCompareWindow', spec.projectId, spec.repoPath, spec.hashes, spec.labels, spec.subjects);
      gitGraphCloseComparePopup();
    },
  });
}
