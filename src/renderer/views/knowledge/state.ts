// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node Knowledge tab's state and actions (legacy project-knowledge-view.js, minus
// the markup): the project folder and each attached folder of a project as a
// codebase-memory-mcp (CBM) code graph. The main process (knowledge.js) runs CBM and
// fills in the CBM project of every call; this module only names the folder. What
// CBM answers is read with KnowledgeModel (shared/src/knowledge-model.ts).
//
// The state lives per project in knowledgeTabs (tab-data.ts), so a redraw of the page (every
// projects-changed) draws the tab again from what it had. The exported names are
// the legacy function names, so the tests and the other files of the tab keep them.
//
// Drawing is KnowledgeTab.tsx's: it sets knTabHooks, which knRedraw,
// knStatusChanged and the actions below go through (legacy renderKnowledgeTab and
// the bar-only redraw), so this module has no React in it.
import * as KnowledgeModel from '../../../../shared/src/knowledge-model';
import { escapeHtml } from '../../ui/utils';
import { pathBasename } from '../worktrees/worktrees-list';
import { alertOnTarget } from '../../ui/overlay-target';
import { pageDeps } from './page-deps';
import type { KnEditor } from './page-deps';
import { knFolderData, knowledgeTabs, knPageHooks, knState } from './tab-data';
import type { KnProject, KnTabState, KnViewData } from './tab-data';
import type { AdrView } from './adr';
import type { CompareView } from './compare';
import type { CoverageView } from './coverage';
import type { SearchView, TraceView } from './explore-state';
import type { ImpactView } from './impact';
import type { KnOverviewData } from './overview';
import type { QueryView } from './query';
import { fieldsIn, textOr } from '../../../common/unknown-values';
import { maybe } from '../../../common/maybe';
import type { WindowApi } from '../../../common/ipc/types';
import type { KnFolderRow, KnFolderStatus, KnStatus } from '../../../common/ipc/knowledge-api';

export type { KnBinary, KnFolderRow, KnFolderStatus, KnInnerGraph, KnResult, KnSettings, KnStatus } from '../../../common/ipc/knowledge-api';
export { knImpactState, knLensState, knowledgeTabs, knSearchState, knState } from './tab-data';
export type { KnLensData, KnProject, KnTabState, KnViewData } from './tab-data';

// --- Data ---

export const KN_VIEW_IDS: string[] = KnowledgeModel.VIEWS.map((v) => v.id);

/** window.api as this tab sees it: a page (a test's world) may not have every call. */
export const knApi = (): Partial<WindowApi> => window.api;

/** The calls of the tab whose answer it reads (common/ipc/knowledge-api.d.ts says what each gives). */
type KnCallName =
  | 'getKnowledgeStatus'
  | 'setKnowledgeSettings'
  | 'setKnowledgeConfig'
  | 'setKnowledgeGlobal'
  | 'knowledgeQuery'
  | 'knowledgeCompare'
  | 'knowledgePrompt'
  | 'knowledgeAdr'
  | 'knowledgeLens'
  | 'knowledgeModules'
  | 'knowledgeIndex'
  | 'knowledgeIndexAll'
  | 'knowledgeDeleteIndex'
  | 'knowledgeDeleteInnerGraph'
  | 'knowledgeLinkCrossRepo'
  | 'knowledgeImportTracesFile'
  | 'knowledgeInstallAgents'
  | 'knowledgeDownloadBinary'
  | 'knowledgePickBinary'
  | 'knowledgeRestart';
type KnAnswers = { [N in KnCallName]: Awaited<ReturnType<WindowApi[N]>> };
type KnCalls = { [N in keyof KnAnswers]: (...args: unknown[]) => Promise<KnAnswers[N]> };

/** Call a preload method of the tab. A missing one throws, as `window.api.x(...)` did. */
export function knCall<N extends KnCallName>(name: N, ...args: unknown[]): Promise<KnAnswers[N]> {
  const calls: KnCalls = window.api;
  return calls[name](...args);
}

/**
 * The folders the tab offers: the status's (the project folder first, then the
 * attached ones, a root also attached once), else, before it comes, the
 * project folder and the attached ones.
 */
export function knFolders(project: KnProject): KnFolderRow[] {
  // The project's row and the status are what was sent: either list may hold a row that names no folder.
  const own: (KnFolderRow | null | undefined)[] = project.folders || [];
  const rows = own.filter((f): f is KnFolderRow => !!f?.path);
  const listed: (KnFolderStatus | null | undefined)[] | undefined = knowledgeTabs.get(project.id)?.status?.folders;
  if (Array.isArray(listed) && listed.length) {
    // The status's own fields first; a worktree's from the project's row when the status lacks them.
    return listed
      .filter((f): f is KnFolderStatus => !!f?.path)
      .map((f) => {
        const row = rows.find((r) => r.path === f.path);
        return row && f.mode !== 'project' ? { ...row, ...f, mode: f.mode || row.mode } : f;
      });
  }
  const attached = rows.filter((f) => f.path !== project.root);
  return project.root ? [{ path: project.root, mode: 'project' }, ...attached] : attached;
}

/** The attached folders among them (not the project folder): those "Link now" links. */
export function knAttachedFolders(project: KnProject): KnFolderRow[] {
  return knFolders(project).filter((f) => f.mode !== 'project');
}

/** A folder's name in the tab: the project folder says what it is. */
export function knFolderLabel(f: KnFolderRow | null | undefined): string {
  return f && f.mode === 'project' ? 'Project folder' : pathBasename(f?.path || '');
}

/** What a worktree folder is a checkout of, and what happens to its graph. */
export function knWorktreeTitle(f: KnFolderRow | null | undefined): string {
  if (!f || f.mode !== 'worktree') return '';
  const of = f.sourcePath ? ` of ${f.sourcePath}` : '';
  const branch = f.branch ? `, branch ${f.branch}` : '';
  return `Worktree${of}${branch}. Its code graph is its own: made when it joins a project with the code graph on, deleted when it leaves the project.`;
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
  if (s.folder && folders.some((f) => f.path === s.folder)) return s.folder;
  const status = s.status?.folders || [];
  const indexed = (f: KnFolderRow): boolean => status.some((x) => x.path === f.path && x.indexed);
  const attached = folders.filter((f) => f.mode !== 'project');
  const pick = attached.find(indexed) || folders.find(indexed) || attached[0] || folders[0];
  return pick ? pick.path : null;
}

export function knFolderStatus(s: KnTabState, folderPath: string | null): KnFolderStatus | null {
  return (s.status?.folders || []).find((f) => f.path === folderPath) || null;
}

/** What each view keeps of a folder, by its id in KnowledgeModel.VIEWS (Compare's is under the folder '*'). */
interface KnViewTypes {
  adr: AdrView;
  compare: CompareView;
  coverage: CoverageView;
  impact: ImpactView;
  overview: KnOverviewData;
  query: QueryView;
  search: SearchView;
  trace: TraceView;
}

/** Per view and folder: the view's own cached data, typed by the view's id. */
export function knViewData<V extends keyof KnViewTypes>(s: KnTabState, view: V, folderPath: string): KnViewTypes[V];
export function knViewData(s: KnTabState, view: string, folderPath: string): KnViewData;
export function knViewData(s: KnTabState, view: string, folderPath: string): object {
  return knFolderData(s, view, folderPath);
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

// The page, for the links to this tab (links.tsx).
knPageHooks.findProject = (projectId) => pageDeps.findTreeProject(projectId);
knPageHooks.showTab = (project) => {
  if (pageDeps.projectTab(project) !== 'knowledge') pageDeps.showProjectTab(project, 'knowledge');
  else knRedraw(project);
};

/** `path` without the slashes and backslashes it ends in (cut by hand: a pattern anchored at the end takes quadratic time). */
export function withoutEndSeparators(path: string): string {
  let end = path.length;
  while (path[end - 1] === '/' || path[end - 1] === '\\') end--;
  return path.slice(0, end);
}

/** A file of a folder as the Files tab names it: relative to the folder. */
export function knRelPath(folderPath: string | null | undefined, file: unknown): string | null {
  const f = textOr(file);
  if (!f) return null;
  const root = withoutEndSeparators(textOr(folderPath));
  if (root && (f === root || f.startsWith(root + '/') || f.startsWith(root + '\\'))) return f.slice(root.length + 1);
  return f.startsWith('/') ? null : f;
}

export function knNumber(n: unknown): string {
  return Number(n || 0).toLocaleString('en-US');
}

export function knStatusSignature(status: KnStatus | null | undefined): string {
  if (!status) return '';
  return JSON.stringify([status.binary?.found, status.binary?.latest, status.binary?.download, status.client?.running, status.client?.error, status.settings, (status.folders || []).map((f) => [f.path, f.name, f.indexed, f.index?.indexed_at, f.index?.nodes, f.index?.cross_repo?.status, f.job, f.error]), status.error]);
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
  return JSON.stringify([s.error, ...statusGate(s.status), knFolders(project).length, folder, ...folderGate(f)]);
}

/** What of the status decides the gate. */
function statusGate(st: KnStatus | null): unknown[] {
  return [!!st, st?.binary?.found?.ok, st?.binary?.download, st?.client?.halted];
}

/** What of the folder shown decides the gate: it has a graph, its first one is being made, or that one failed. */
function folderGate(f: KnFolderStatus | null): boolean[] {
  const indexed = !!f?.indexed;
  const first = !!(f?.job && KnowledgeModel.jobActive(f.job) && !f.indexed);
  return [indexed, first, !f?.indexed && f?.job?.state === 'failed'];
}

export async function knLoadStatus(project: KnProject): Promise<boolean> {
  const s = knState(project);
  const request = ++s.statusRequest;
  s.loading = true;
  const result = await knCall('getKnowledgeStatus', project.id);
  if (request !== s.statusRequest) return false;
  s.loading = false;
  s.stale = false;
  const failed = maybe(result)?.error;
  if (failed) {
    const changed = s.error !== failed;
    s.error = failed;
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
    alertOnTarget(result.error);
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
  if (maybe(result)?.error) await knLoadStatus(project);
  knRedraw(project);
}

export async function knPickBinary(project: KnProject): Promise<void> {
  const result = maybe(await knCall('knowledgePickBinary'));
  if (result?.canceled) return;
  if (knToastError(result)) return;
  knState(project).stale = true;
  knRedraw(project);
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
    const ed = pageDeps.projectEditors().get(project.id);
    return ed && ed.root === folderPath && ed.rel === rel && ed.panel?.editorView ? ed : null;
  };
  for (let i = 0; i < 80; i++) {
    const ed = showing();
    if (ed) {
      if (line) ed.panel?.selectRange(Number(line), 0, 0);
      return;
    }
    if (i === 8) pageDeps.openFileInProjectEditor(project, rel, { root: folderPath });
    await new Promise<void>((r) => {
      setTimeout(r, 50);
    });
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
  const reading = maybe(knApi().readProjectFile?.(folder, '.cbmignore'));
  const exists = await reading?.catch(() => null);
  if (!exists || fieldsIn(exists).error) {
    const { error } = fieldsIn(await window.api.createProjectEntry(folder, '', '.cbmignore', 'file'));
    if (error && !/exist/i.test(textOr(error))) {
      alertOnTarget(error);
      return;
    }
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
  return pageDeps.gitGraphOpenDialog(options);
}

export function knConfirmDelete(project: KnProject, folder: string, body: HTMLElement): void {
  const name = pathBasename(folder);
  const handle: KnDialogHandle = knOpenDialog({
    title: `Delete the code graph of ${name}?`,
    bodyHtml: `<p class="kn-dialog-text">codebase-memory-mcp forgets everything it read in <span class="mono">${escapeHtml(folder)}</span>, and its decision record (ADR). Your agents lose it too. The folder itself is not touched; index it again to get the graph back.</p>`,
    primaryLabel: 'Delete graph',
    primaryDanger: true,
    onSubmit: async () => {
      const r = maybe(await knCall('knowledgeDeleteIndex', project.id, folder));
      if (r?.error) throw new Error(r.error);
      handle.close();
      const s = knState(project);
      dropFolderData(s, folder);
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

/** Forget what every view has read of a folder. */
function dropFolderData(s: KnTabState, folder: string): void {
  for (const byView of Object.values(s.views)) Reflect.deleteProperty(byView, folder);
}

/** Whether a change for this reason takes away what the views have read of its folder. */
const outdatesData = (reason: string | undefined): boolean => reason === 'adr' || reason === 'traces' || reason === 'deleted';

/** Mark the tabs a change is for as out of date, and drop the data it takes away. */
function markChanged(p: KnChangedPayload): void {
  for (const [id, s] of knowledgeTabs) {
    if (p.projectId && p.projectId !== id) continue;
    s.stale = true;
    if (p.folderPath && outdatesData(p.reason)) dropFolderData(s, p.folderPath);
    knChangedProjects.add(id);
  }
}

/** Read the status again for the project shown, when a change was for it and its tab is up. */
async function reloadChanged(): Promise<void> {
  const ids = [...knChangedProjects];
  knChangedProjects.clear();
  const project = pageDeps.selectedProject() ?? null;
  if (!project || !ids.includes(project.id) || pageDeps.projectTab(project) !== 'knowledge') return;
  const changed = await knLoadStatus(project);
  if (changed) knStatusChanged(project);
}

export function knOnChanged(payload?: unknown): void {
  markChanged(payload || {});
  if (knChangedTimer) clearTimeout(knChangedTimer);
  knChangedTimer = setTimeout(() => {
    void reloadChanged();
  }, 250);
}

let subscribedApi: unknown = null;

/** Listen to the main process's knowledge-changed events (legacy: at the end of the file). Once per page. */
export function knSubscribeChanges(): void {
  if (maybe(globalThis.window) === undefined) return;
  const api = maybe(knApi());
  if (!api?.onKnowledgeChanged || subscribedApi === api) return;
  subscribedApi = api;
  api.onKnowledgeChanged(knOnChanged);
}
