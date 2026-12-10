// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node Knowledge tab's state and actions (legacy project-knowledge-view.js, minus
// the markup): the project folder and each attached folder of a project as a
// codebase-memory-mcp (CBM) code graph. The main process (knowledge.js) runs CBM and
// fills in the CBM project of every call; this module only names the folder. What
// CBM answers is read with KnowledgeModel (shared/src/knowledge-model.ts).
//
// The state lives per project in knowledgeTabs, so a redraw of the page (every
// projects-changed) draws the tab again from what it had. The exported names are
// the legacy function names, so the tests and the other files of the tab keep them.
//
// Drawing is KnowledgeTab.tsx's: it sets knTabHooks, which knRedraw,
// knStatusChanged and the actions below go through (legacy renderKnowledgeTab and
// the bar-only redraw), so this module has no React in it.
import * as KnowledgeModel from '../../../../shared/src/knowledge-model';
import type { IndexJob } from '../../../../shared/src/knowledge-model';
import { escapeHtml } from '../../ui/utils';
import { pathBasename } from '../worktrees/worktrees-list';
import { alertOnTarget } from '../../ui/overlay-target';
import { pageDeps } from './page-deps';

// --- Data ---

/** A folder of the project as the project keeps it, or as the status lists it. */
export interface KnFolderRow {
  path: string;
  mode?: string;
  sourcePath?: string;
  branch?: string;
  [key: string]: unknown;
}

/** The project the tab is drawn for (the project row of the projects page). */
export interface KnProject {
  id: string;
  root?: string;
  name?: string;
  folders?: KnFolderRow[] | null;
  [key: string]: unknown;
}

/** One graph's index, as CBM's index_status lists it. */
export interface KnIndexInfo {
  indexed_at?: string;
  nodes?: number;
  cross_repo?: { status?: string; [key: string]: unknown };
  [key: string]: unknown;
}

/** A folder as the status lists it. */
export interface KnFolderStatus extends KnFolderRow {
  name?: string;
  indexed?: boolean;
  index?: KnIndexInfo;
  job?: IndexJob | null;
  error?: unknown;
  shared?: boolean;
  inner?: unknown[];
}

export interface KnBinaryFound {
  path: string;
  version: string;
  source?: string;
  ok?: boolean;
}

export interface KnDownload {
  step?: string;
  error?: string | null;
}

export interface KnBinary {
  found?: KnBinaryFound | null;
  latest?: string;
  download?: KnDownload | null;
  minimum?: string;
  pinned?: string;
  canDownload?: boolean;
  installDir?: string;
  releasePage?: string;
  updateAvailable?: boolean;
  [key: string]: unknown;
}

export interface KnSettings {
  enabled?: boolean;
  autoRefresh?: boolean;
  crossRepo?: boolean;
  mode?: string;
  toolProfile?: string;
  [key: string]: unknown;
}

/** The answer of get-knowledge-status. */
export interface KnStatus {
  binary?: KnBinary;
  client?: { running?: boolean; error?: string; halted?: boolean; [key: string]: unknown };
  settings?: KnSettings;
  folders?: KnFolderStatus[];
  agents?: Record<string, string | undefined>;
  error?: string;
  [key: string]: unknown;
}

/** What one view keeps for one folder (the view's own, filled by its renderer). */
export type KnViewData = Record<string, unknown>;

/** The tab's state of one project (legacy knState). */
export interface KnTabState {
  view: string;
  folder: string | null;
  status: KnStatus | null;
  statusSig: string;
  statusRequest: number;
  loading: boolean;
  error: string | null;
  stale: boolean;
  /** view id → folder path → the view's data (knViewData). */
  views: Record<string, Record<string, KnViewData>>;
  /** knGateSignature as of the last whole draw of the tab. */
  gateSig?: string;
}

/** Any answer of a preload call: { error } when it failed. */
export interface KnResult {
  error?: unknown;
  canceled?: boolean;
  settings?: KnSettings;
  [key: string]: unknown;
}

export const knowledgeTabs = new Map<string, KnTabState>(); // projectId → state
export const KN_VIEW_IDS: string[] = KnowledgeModel.VIEWS.map(v => v.id);

export function knState(project: KnProject): KnTabState {
  let s = knowledgeTabs.get(project.id);
  if (!s) {
    s = { view: 'overview', folder: null, status: null, statusSig: '', statusRequest: 0, loading: false, error: null, stale: true, views: {} };
    knowledgeTabs.set(project.id, s);
  }
  return s;
}

type KnApi = Record<string, ((...args: unknown[]) => unknown) | undefined> & { platform?: string };

/** window.api, loosely: the calls this tab makes, by name, as the legacy file made them. */
export const knApi = (): KnApi => window.api as unknown as KnApi;

/** Call a preload method of the tab. A missing one throws, as `window.api.x(...)` did. */
export function knCall<T = KnResult>(name: string, ...args: unknown[]): Promise<T> {
  return (knApi()[name] as (...a: unknown[]) => Promise<T>)(...args);
}

/**
 * The folders the tab offers: the status's (the project folder first, then the
 * attached ones, a root also attached once), else, before it comes, the
 * project folder and the attached ones.
 */
export function knFolders(project: KnProject): KnFolderRow[] {
  const rows = (project.folders || []).filter(f => f && f.path);
  const listed = knowledgeTabs.get(project.id)?.status?.folders;
  if (Array.isArray(listed) && listed.length) {
    // The status's own fields first; a worktree's from the project's row when the status lacks them.
    return listed.filter(f => f && f.path).map(f => {
      const row = rows.find(r => r.path === f.path);
      return row && f.mode !== 'project' ? { ...row, ...f, mode: f.mode || row.mode } : f;
    });
  }
  const attached = rows.filter(f => f.path !== project.root);
  return project.root ? [{ path: project.root, mode: 'project' }, ...attached] : attached;
}

/** The attached folders among them (not the project folder): those "Link now" links. */
export function knAttachedFolders(project: KnProject): KnFolderRow[] {
  return knFolders(project).filter(f => f.mode !== 'project');
}

/** A folder's name in the tab: the project folder says what it is. */
export function knFolderLabel(f: KnFolderRow | null | undefined): string {
  return f && f.mode === 'project' ? 'Project folder' : pathBasename(f?.path || '');
}

/** What a worktree folder is a checkout of, and what happens to its graph. */
export function knWorktreeTitle(f: KnFolderRow | null | undefined): string {
  if (!f || f.mode !== 'worktree') return '';
  const of = f.sourcePath ? ` of ${f.sourcePath}` : '';
  return `Worktree${of}${f.branch ? `, branch ${f.branch}` : ''}. Its code graph is its own: made when it joins a project with the code graph on, deleted when it leaves the project.`;
}

/** The title of the "project folder" label. */
export function knProjectTitle(f: KnFolderRow): string {
  return `${f.path}: the project's own folder (plans, notes, tools), where its sessions start. Its graph keeps out the folders inside it that have one of their own.`;
}

/**
 * The folder the tab shows: the one picked, else the first attached folder with
 * a graph (the code), else the project folder's graph, else the first attached
 * folder, else the project folder.
 */
export function knFolder(project: KnProject, s: KnTabState = knState(project)): string | null {
  const folders = knFolders(project);
  if (s.folder && folders.some(f => f.path === s.folder)) return s.folder;
  const status = s.status?.folders || [];
  const indexed = (f: KnFolderRow): boolean => status.some(x => x.path === f.path && x.indexed);
  const attached = folders.filter(f => f.mode !== 'project');
  const pick = attached.find(indexed) || folders.find(indexed) || attached[0] || folders[0];
  return pick ? pick.path : null;
}

export function knFolderStatus(s: KnTabState, folderPath: string | null): KnFolderStatus | null {
  return (s.status?.folders || []).find(f => f.path === folderPath) || null;
}

/** Per view and folder: the view's own cached data. */
export function knViewData<T extends object = KnViewData>(s: KnTabState, view: string, folderPath: string): T {
  const byView = s.views[view] || (s.views[view] = {});
  return (byView[folderPath] || (byView[folderPath] = {})) as T;
}

// --- The views the tab offers beyond Overview and Settings, and their data ---

/** The Search view's data of a folder (legacy knSearchState, project-knowledge-explore.js). */
export interface KnSearchData {
  init?: boolean;
  kind: string;
  query: string;
  label: string;
  meaning: boolean;
  namePattern: string;
  filePattern: string;
  regex: boolean;
  results: unknown;
  loading: boolean;
  error: unknown;
  symbol: unknown;
  autorun?: boolean;
  [key: string]: unknown;
}

/** The Impact view's data of a folder (legacy knImpactState, project-knowledge-analysis.js). */
export interface KnImpactData {
  init?: boolean;
  against: string;
  ref: string;
  scope: string;
  depth: number;
  fixpoint: boolean;
  result: unknown;
  loading: boolean;
  error: unknown;
  autorun?: boolean;
  [key: string]: unknown;
}

/** The Lens view's data of a folder (legacy knLensState, project-knowledge-lens.js). */
export interface KnLensData {
  init?: boolean;
  workspace: string;
  info: Record<string, unknown> | null;
  loading: boolean;
  error: unknown;
  [key: string]: unknown;
}

export function knSearchState(s: KnTabState, folder: string): KnSearchData {
  const d = knViewData<KnSearchData>(s, 'search', folder);
  if (!d.init) Object.assign(d, { init: true, kind: 'symbols', query: '', label: '', meaning: false, namePattern: '', filePattern: '', regex: false, results: null, loading: false, error: null, symbol: null });
  return d;
}

export function knImpactState(s: KnTabState, folder: string): KnImpactData {
  const d = knViewData<KnImpactData>(s, 'impact', folder);
  if (!d.init) Object.assign(d, { init: true, against: 'uncommitted', ref: '', scope: 'impact', depth: 2, fixpoint: false, result: null, loading: false, error: null });
  return d;
}

export function knLensState(s: KnTabState, folder: string): KnLensData {
  const d = knViewData<KnLensData>(s, 'lens', folder);
  if (!d.init) Object.assign(d, { init: true, workspace: 'galaxy', info: null, loading: false, error: null });
  return d;
}

// --- Where the tab is drawn ---

/** The tab's element in the project page, as the legacy knRedraw found it. */
export function knBody(): HTMLElement | null {
  return pageDeps.projectViewer()?.querySelector<HTMLElement>('#ws-body.kn-body') ?? null;
}

export function knVisible(project: KnProject, body: HTMLElement | null | undefined): boolean {
  return !!(body && body.isConnected && pageDeps.selectedProject()?.id === project.id && pageDeps.projectTab(project) === 'knowledge');
}

/**
 * What KnowledgeTab.tsx gives this module to draw with: the whole tab in a body
 * (legacy renderKnowledgeTab) and only the bar beside the views (the second half
 * of legacy knStatusChanged). Set when KnowledgeTab.tsx loads.
 */
export const knTabHooks: {
  render(project: KnProject, body: HTMLElement): void;
  refreshBar(project: KnProject, body: HTMLElement): void;
} = {
  render: () => undefined,
  refreshBar: () => undefined,
};

/** Draw the tab into the project page's body. */
export function renderKnowledgeTab(project: KnProject, body: HTMLElement): void {
  knTabHooks.render(project, body);
}

export function knRedraw(project: KnProject): void {
  const body = knBody();
  if (body && knVisible(project, body)) renderKnowledgeTab(project, body);
}

/** A file of a folder as the Files tab names it: relative to the folder. */
export function knRelPath(folderPath: string | null | undefined, file: unknown): string | null {
  const f = String(file || '');
  if (!f) return null;
  const root = String(folderPath || '').replace(/[\\/]+$/, '');
  if (root && (f === root || f.startsWith(root + '/') || f.startsWith(root + '\\'))) return f.slice(root.length + 1);
  return f.startsWith('/') ? null : f;
}

export function knNumber(n: unknown): string {
  return Number(n || 0).toLocaleString('en-US');
}

export function knStatusSignature(status: KnStatus | null | undefined): string {
  if (!status) return '';
  return JSON.stringify([
    status.binary?.found, status.binary?.latest, status.binary?.download, status.client?.running, status.client?.error, status.settings,
    (status.folders || []).map(f => [f.path, f.name, f.indexed, f.index?.indexed_at, f.index?.nodes, f.index?.cross_repo?.status, f.job, f.error]),
    status.error,
  ]);
}

/**
 * What decides which page the view shows (the gate) or that Overview and
 * Settings, which show the status itself, must be drawn again. A change in
 * anything else (a refresh's job, when a folder was indexed) only redraws
 * the bar, so what is typed in a view and its focus stay.
 */
export function knGateSignature(project: KnProject, s: KnTabState): string {
  const folder = knFolder(project, s);
  const f = knFolderStatus(s, folder);
  const st = s.status;
  return JSON.stringify([
    s.error, !!st, st?.binary?.found?.ok, st?.binary?.download, st?.client?.halted, knFolders(project).length, folder,
    !!f?.indexed, !!(f?.job && KnowledgeModel.jobActive(f.job) && !f.indexed), !f?.indexed && f?.job?.state === 'failed',
  ]);
}

export async function knLoadStatus(project: KnProject): Promise<boolean> {
  const s = knState(project);
  const request = ++s.statusRequest;
  s.loading = true;
  const result = await knCall<KnStatus>('getKnowledgeStatus', project.id);
  if (request !== s.statusRequest) return false;
  s.loading = false;
  s.stale = false;
  if (result?.error) {
    const changed = s.error !== result.error;
    s.error = result.error;
    return changed;
  }
  s.error = null;
  const sig = knStatusSignature(result);
  const changed = sig !== s.statusSig;
  s.status = result;
  s.statusSig = sig;
  return changed;
}

/** After the status changed: the whole tab when the gate or a status view needs it, else only the bar. */
export function knStatusChanged(project: KnProject): void {
  const body = knBody();
  if (!body || !knVisible(project, body)) return;
  const s = knState(project);
  const bar = body.querySelector('.kn-subnav');
  if (!bar || s.view === 'overview' || s.view === 'settings' || knGateSignature(project, s) !== s.gateSig) {
    renderKnowledgeTab(project, body);
    return;
  }
  knTabHooks.refreshBar(project, body);
}

// --- Actions ---

export function knToastError(result: { error?: unknown } | null | undefined): boolean {
  if (result?.error) {
    alertOnTarget(result.error as string);
    return true;
  }
  return false;
}

export async function knIndex(project: KnProject, folder: string | null, body: HTMLElement, mode?: string): Promise<void> {
  if (!folder) return;
  const s = knState(project);
  const result = await knCall('knowledgeIndex', project.id, folder, mode ? { mode } : {});
  if (knToastError(result)) return;
  s.stale = true;
  await knLoadStatus(project);
  if (knVisible(project, body)) renderKnowledgeTab(project, body);
}

export async function knIndexAll(project: KnProject, body: HTMLElement, mode?: string): Promise<void> {
  const result = await knCall('knowledgeIndexAll', project.id, mode ? { mode } : {});
  if (knToastError(result)) return;
  knState(project).stale = true;
  await knLoadStatus(project);
  if (knVisible(project, body)) renderKnowledgeTab(project, body);
}

export async function knDownload(project: KnProject): Promise<void> {
  const pending = knCall('knowledgeDownloadBinary');
  knState(project).stale = true;
  setTimeout(() => knRedraw(project), 100);
  const result = await pending;
  knState(project).stale = true;
  if (result?.error) await knLoadStatus(project);
  knRedraw(project);
}

export async function knPickBinary(project: KnProject): Promise<void> {
  const result = await knCall('knowledgePickBinary');
  if (result?.canceled) return;
  if (knToastError(result)) return;
  knState(project).stale = true;
  knRedraw(project);
}

interface KnEditor {
  root?: string;
  rel?: string;
  panel?: { editorView?: unknown; selectRange(line: number, from: number, to: number): void };
}

/**
 * Open a folder's file in the Files tab, at a line when given. The Files tab
 * opens its selected file when it draws, so the file is selected first and
 * the line is picked once the editor shows it.
 */
export async function knOpenInFiles(project: KnProject, folderPath: string, file: unknown, line?: unknown): Promise<void> {
  const rel = knRelPath(folderPath, file);
  if (!rel) return;
  const ui = pageDeps.filesUi(project);
  if (ui) ui.root = folderPath;
  const fs = pageDeps.filesState(project, folderPath);
  if (fs) fs.selected = rel;
  pageDeps.showProjectTab(project, 'files');
  const showing = (): KnEditor | null => {
    const ed = pageDeps.projectEditors().get(project.id) as KnEditor | undefined | null;
    return ed && ed.root === folderPath && ed.rel === rel && ed.panel?.editorView ? ed : null;
  };
  for (let i = 0; i < 80; i++) {
    const ed = showing();
    if (ed) {
      if (line) ed.panel?.selectRange(Number(line), 0, 0);
      return;
    }
    if (i === 8) pageDeps.openFileInProjectEditor(project, rel, { root: folderPath });
    await new Promise<void>(r => { setTimeout(r, 50); });
  }
}

/** A symbol by qualified name: its file and first line come from get_code_snippet. */
export async function knOpenQn(project: KnProject, folderPath: string, qn: string): Promise<void> {
  const r = await knCall('knowledgeQuery', project.id, folderPath, 'get_code_snippet', { qualified_name: qn, source_mode: 'outline', max_lines: 1 });
  if (knToastError(r)) return;
  const amb = KnowledgeModel.ambiguity(r);
  const target = amb ? amb.suggestions[0] : KnowledgeModel.snippetModel(r);
  if (target?.file) void knOpenInFiles(project, folderPath, target.file, target.start);
}

/**
 * The Search view's symbol panel, which the explore views give the tab (legacy:
 * the global knOpenSymbolPanel of project-knowledge-explore.js). Set it with
 * setKnSymbolPanel; until then a symbol opens in its file.
 */
let knSymbolPanel: ((project: KnProject, folder: string, qn: string) => void) | null = null;

export function setKnSymbolPanel(open: ((project: KnProject, folder: string, qn: string) => void) | null): void {
  knSymbolPanel = open;
}

/** A symbol from anywhere in the tab: the Search view's panel when it exists, else its file. */
export function knShowSymbol(project: KnProject, folder: string, qn: string): void {
  if (knSymbolPanel) knSymbolPanel(project, folder, qn);
  else void knOpenQn(project, folder, qn);
}

/** .cbmignore in the Files tab's editor, made empty first when the folder has none. */
export async function knEditIgnore(project: KnProject, folder: string): Promise<void> {
  const exists = await (knApi().readProjectFile?.(folder, '.cbmignore') as Promise<KnResult | null> | undefined)?.catch(() => null);
  if (!exists || exists.error) {
    const made = await knCall('createProjectEntry', folder, '', '.cbmignore', 'file');
    if (made?.error && !/exist/i.test(String(made.error))) { alertOnTarget(made.error as string); return; }
  }
  void knOpenInFiles(project, folder, '.cbmignore');
}

/** The dialog scaffold of the legacy pages (git-graph-dialogs.js gitGraphOpenDialog). */
export interface KnDialogHandle {
  close(): void;
  dialog: HTMLElement;
}

export interface KnDialogOptions {
  title: string;
  bodyHtml: string;
  primaryLabel?: string;
  primaryDanger?: boolean;
  focusSelector?: string;
  onSubmit: () => Promise<void>;
}

export function knOpenDialog(options: KnDialogOptions): KnDialogHandle {
  return pageDeps.gitGraphOpenDialog(options) as KnDialogHandle;
}

export function knConfirmDelete(project: KnProject, folder: string, body: HTMLElement): void {
  const name = pathBasename(folder);
  const handle: KnDialogHandle = knOpenDialog({
    title: `Delete the code graph of ${name}?`,
    bodyHtml: `<p class="kn-dialog-text">codebase-memory-mcp forgets everything it read in <span class="mono">${escapeHtml(folder)}</span>, and its decision record (ADR). Your agents lose it too. The folder itself is not touched; index it again to get the graph back.</p>`,
    primaryLabel: 'Delete graph',
    primaryDanger: true,
    onSubmit: async () => {
      const r = await knCall('knowledgeDeleteIndex', project.id, folder);
      if (r?.error) throw new Error(r.error as string);
      handle.close();
      const s = knState(project);
      for (const byView of Object.values(s.views)) delete byView[folder];
      s.stale = true;
      await knLoadStatus(project);
      if (knVisible(project, body)) renderKnowledgeTab(project, body);
    },
  });
}

// --- Live updates ---

let knChangedTimer: ReturnType<typeof setTimeout> | null = null;
const knChangedProjects = new Set<string>();

export interface KnChangedPayload {
  projectId?: string;
  folderPath?: string;
  reason?: string;
}

export function knOnChanged(payload?: unknown): void {
  const p = (payload || {}) as KnChangedPayload;
  for (const [id, s] of knowledgeTabs) {
    if (p.projectId && p.projectId !== id) continue;
    s.stale = true;
    if (p.folderPath && (p.reason === 'adr' || p.reason === 'traces' || p.reason === 'deleted')) {
      for (const byView of Object.values(s.views)) delete byView[p.folderPath];
    }
    knChangedProjects.add(id);
  }
  if (knChangedTimer) clearTimeout(knChangedTimer);
  knChangedTimer = setTimeout(async () => {
    const ids = [...knChangedProjects];
    knChangedProjects.clear();
    const project = (pageDeps.selectedProject() as KnProject | null | undefined) ?? null;
    if (!project || !ids.includes(project.id) || pageDeps.projectTab(project) !== 'knowledge') return;
    const changed = await knLoadStatus(project);
    if (changed) knStatusChanged(project);
  }, 250);
}

let subscribedApi: unknown = null;

/** Listen to the main process's knowledge-changed events (legacy: at the end of the file). Once per page. */
export function knSubscribeChanges(): void {
  if (typeof window === 'undefined' || !window.api?.onKnowledgeChanged || subscribedApi === window.api) return;
  subscribedApi = window.api;
  window.api.onKnowledgeChanged(knOnChanged);
}
