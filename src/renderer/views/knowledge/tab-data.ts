// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Node Knowledge tab keeps of each project: the state of the tab and, per view and folder, the view's data.
// state.ts hands these on with the tab's actions. Apart from it, with nothing of the page imported, so that the
// links of the tab (links.tsx), which the Files tab, the Git views and the Worktrees tab import, do not import those
// views back.
import type { KnFolderRow, KnLensInfo, KnStatus } from '../../../common/ipc/knowledge-api';

/** The project the tab is drawn for (the project row of the projects page). */
export interface KnProject {
  id: string;
  root?: string;
  name?: string;
  folders?: KnFolderRow[] | null;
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

export const knowledgeTabs = new Map<string, KnTabState>(); // projectId → state

export function knState(project: KnProject): KnTabState {
  let s = knowledgeTabs.get(project.id);
  if (!s) {
    s = { view: 'overview', folder: null, status: null, statusSig: '', statusRequest: 0, loading: false, error: null, stale: true, views: {} };
    knowledgeTabs.set(project.id, s);
  }
  return s;
}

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
  info: KnLensInfo | null;
  loading: boolean;
  error: unknown;
  [key: string]: unknown;
}

/** The views whose data has a type here, by id. */
interface KnTypedData {
  search: KnSearchData;
  impact: KnImpactData;
  lens: KnLensData;
}

/** A store read as one that may lack the key. */
type Sparse<T> = Partial<Record<string, T>>;

/** Per view and folder: the view's own cached data, made empty the first time. */
export function knFolderData<V extends keyof KnTypedData>(s: KnTabState, view: V, folderPath: string): KnTypedData[V];
export function knFolderData(s: KnTabState, view: string, folderPath: string): object;
export function knFolderData(s: KnTabState, view: string, folderPath: string): object {
  const views: Sparse<Record<string, KnViewData>> = s.views;
  const byView: Sparse<KnViewData> = (views[view] ??= {});
  byView[folderPath] ??= {};
  return byView[folderPath];
}

export function knSearchState(s: KnTabState, folder: string): KnSearchData {
  const d = knFolderData(s, 'search', folder);
  if (!d.init) Object.assign(d, { init: true, kind: 'symbols', query: '', label: '', meaning: false, namePattern: '', filePattern: '', regex: false, results: null, loading: false, error: null, symbol: null });
  return d;
}

export function knImpactState(s: KnTabState, folder: string): KnImpactData {
  const d = knFolderData(s, 'impact', folder);
  if (!d.init) Object.assign(d, { init: true, against: 'uncommitted', ref: '', scope: 'impact', depth: 2, fixpoint: false, result: null, loading: false, error: null });
  return d;
}

export function knLensState(s: KnTabState, folder: string): KnLensData {
  const d = knFolderData(s, 'lens', folder);
  if (!d.init) Object.assign(d, { init: true, workspace: 'galaxy', info: null, loading: false, error: null });
  return d;
}

/** What links.tsx asks of the project page. */
interface KnPageHooks {
  findProject?: (projectId: string) => KnProject | null | undefined;
  /** The project's page on this tab, or the tab drawn again when it is there already. */
  showTab?: (project: KnProject) => void;
}

/** Set by state.ts when it loads, as KnowledgeTab.tsx sets knTabHooks; read when a link is used. */
export const knPageHooks: KnPageHooks = {};
