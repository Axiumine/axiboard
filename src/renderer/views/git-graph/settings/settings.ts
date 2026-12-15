// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Secondary/administrative UI for the Git Graph tab, split out of
// project-git-graph-view.js purely to keep that file a manageable size: the
// Repository Settings drawer (remotes, user details, issue linking, pull
// request configuration, per-repo display toggles, export), the Global
// Preferences panel (the app-wide equivalent of the extension's own
// editor-level settings), the repo-committed-config trust prompt, and Code
// Review session bookkeeping. None of this file talks to git directly —
// everything here either renders markup or round-trips through
// window.api.{get,set}GitGraphRepoConfig / GlobalPreferences, the same as
// project-git-graph-view.js's own persistence calls.
//
// The four dialogs this drawer opens for remote/user-details management
// (gitGraphShowAddRemoteDialog, ShowEditRemoteDialog, ShowDeleteRemoteDialog,
// ShowFetchRemoteDialog) and the three for issue linking / pull requests /
// trusting a repo-committed config (ShowUserDetailsDialog,
// ShowIssueLinkingDialog, ShowPullRequestConfigDialog,
// ShowTrustRepoConfigDialog) live in git-graph-dialogs and are always
// called through gitGraphOptionalDialog() below, which degrades gracefully
// if a given one isn't loaded yet — the same discipline
// project-git-graph-view.js already uses for every optional cross-file call.
//
// Uses the Git Graph's other modules, looked up when called (page-deps.ts): from
// the old project-git-graph-view.js gitGraphApi, gitGraphSaveUiPrefs,
// gitGraphLoadGraph, gitGraphPaint, gitGraphPaintDetailsOnly,
// gitGraphStillActive, gitGraphToggleSettings; pathBasename, gitGraphIcon.
// The drawer's markup is SettingsPanels.tsx, drawn by SettingsDrawer.tsx as the
// live React root of the drawer (root.tsx).
import { createElement } from 'react';
import { SettingsDrawerContent } from './SettingsDrawer';
import type { DrawerPanel } from './SettingsDrawer';
import { gitGraphAddDrawerNote, gitGraphAdvancedError, gitGraphResetDrawerNotes, gitGraphSetAdvancedError } from './DrawerNotes';
import type { GlobalPrefsView, RepositoryConfigView, RepositorySettingsProps } from './SettingsPanels';
import { gitGraphDraw, gitGraphHostStyle } from '../root';
import type { GgDraw } from '../root';
import type { GgProject as GgDrawProject, GgState as GgDrawState } from '../types';
import { pageDeps } from '../page-deps';

export {
  GG_DATE_FORMAT_OPTIONS, GG_DATE_TYPE_OPTIONS, GG_GRAPH_STYLE_OPTIONS, GG_UNCOMMITTED_STYLE_OPTIONS, GG_ORDER_OPTIONS, GG_FILE_VIEW_OPTIONS,
  GG_DETAILS_LOCATION_OPTIONS, GG_DROPDOWN_ORDER_OPTIONS, GG_REF_ALIGNMENT_OPTIONS, GG_FETCH_AVATARS_OPTIONS,
} from './SettingsPanels';

export const GG_EXTERNAL_CONFIG_FILENAME = '.axiboard-git-graph.json';
export const GG_EXTERNAL_CONFIG_FIELDS = ['issueLinking', 'pullRequestProvider', 'customDisplayName'];

/** The project a tab belongs to (what the view passes on). */
export interface GgProject { id?: unknown; [key: string]: unknown }
export interface GgRepo { path: string; [key: string]: unknown }
export interface GgRemote { name: string; url?: string; remote?: string }

/** A repository's config as the desktop keeps it (the fields this file reads). */
export interface RepoConfig extends RepositoryConfigView {
  trustedExternalConfig?: boolean;
  branchDropdownSelection?: string[];
  showRemoteBranches?: boolean;
  columnWidths?: Record<string, number>;
  showTags?: boolean;
  showStashes?: boolean;
  showUncommittedChanges?: boolean;
  onLoadShowCheckedOutBranch?: boolean;
  codeReview?: Record<string, { reviewedPaths?: string[]; startedAt?: number } | undefined>;
  muteMergeCommits?: boolean;
  muteNonAncestors?: boolean;
  onlyFollowFirstParent?: boolean;
  includeCommitsMentionedByReflogs?: boolean;
}

/** The app-wide preferences as the desktop keeps them. */
export interface GlobalPrefs extends GlobalPrefsView {
  dateType?: string;
  columnVisibility?: { date?: boolean; author?: boolean; commit?: boolean };
  combineLocalAndRemoteBranchLabels?: boolean;
  markdownRendering?: boolean;
  compactFolders?: boolean;
  loadMoreAutomatically?: boolean;
  fetchAvatars?: boolean;
  dialogDefaults?: unknown;
  contextMenuActionsVisibility?: unknown;
  customBranchGlobPatterns?: unknown;
  customPullRequestProviders?: unknown;
  customEmojiShortcodeMappings?: unknown;
}

/** What a History of several repositories keeps for each repository shown. */
export interface RepoSlice {
  repoConfig?: RepoConfig | null;
  branchSelection?: unknown;
  showTags?: boolean;
  showStashesPref?: boolean;
  showUncommittedChangesPref?: boolean;
  includeReflogCommits?: boolean;
  [key: string]: unknown;
}

export interface CodeReviewState { key: string; reviewedPaths: Set<string>; startedAt?: number }

export interface ReviewDetails {
  mode?: string;
  kind?: string;
  hash?: string;
  fromHash?: string;
  toHash?: string;
}

/** The tab's working state (the fields this file reads and writes). */
export interface SettingsState {
  repositories?: GgRepo[];
  selectedRepo?: string | null;
  repoConfig?: RepoConfig | null;
  remotes?: GgRemote[];
  globalPrefs?: GlobalPrefs | null;
  headBranchName?: string;
  rawCommits?: { subject?: string }[];
  settingsTab?: string;
  avatarCache?: Map<unknown, unknown>;
  branchSelection?: unknown;
  showRemoteBranches?: boolean;
  order?: string;
  firstParentOnly?: boolean;
  muteMergeCommits?: boolean;
  muteNonAncestors?: boolean;
  columnWidths?: unknown;
  includeReflogCommits?: boolean;
  showTags?: boolean;
  showStashesPref?: boolean;
  showUncommittedChangesPref?: boolean;
  slices?: Map<string, RepoSlice>;
  trustPromptShownFor?: Set<string>;
  detailsData?: ReviewDetails | null;
  codeReview?: CodeReviewState | null;
  [key: string]: unknown;
}

interface ApiResult { ok?: boolean; error?: string; config?: RepoConfig; preferences?: GlobalPrefs; content?: unknown; details?: unknown; [key: string]: unknown }
type Body = HTMLElement;

const gitGraphApi = (name: string, ...args: unknown[]): Promise<ApiResult | null> => pageDeps.gitGraphApi(name, ...args) as Promise<ApiResult | null>;
const pathBasename = (p: string): string => pageDeps.pathBasename(p);

// --- Small shared helpers ---

export function gitGraphOptionalDialog(name: string, ...args: unknown[]): unknown {
  const fn = (pageDeps as unknown as Record<string, unknown>)[name];
  if (typeof fn !== 'function') {
    // Not one of the dialogs page-deps.ts knows: never a native alert popup, just decline the open.
    if (typeof console !== 'undefined') console.error(`Git Graph: ${name} is not available yet.`);
    return Promise.resolve(null);
  }
  return (fn as (...args: unknown[]) => unknown)(...args);
}

// --- Repository picker ordering ---

export function gitGraphSortRepositories(repos: readonly GgRepo[] | null | undefined, order?: string): GgRepo[] {
  const list = [...(repos || [])];
  if (order === 'name') {
    list.sort((a, b) => (pathBasename(a.path) || a.path).localeCompare(pathBasename(b.path) || b.path));
  } else if (order === 'fullPath') {
    list.sort((a, b) => a.path.localeCompare(b.path));
  }
  // 'attachmentOrder' (the default): leave in the order the project already lists them.
  // The project folder (a repository of its own) stays the first tab whatever the order.
  return [...list.filter(repo => repo.project), ...list.filter(repo => !repo.project)];
}

// --- Per-remote branch visibility ---

export function gitGraphVisibleRemotes<R extends { remote?: string; name?: string }>(remotes: readonly R[] | null | undefined, perRemoteVisibility?: Record<string, unknown> | null): R[] {
  const hidden = perRemoteVisibility || {};
  return (remotes || []).filter(r => hidden[(r.remote || r.name) as string] !== false);
}

// --- On-load behaviour — applied once, right after a repo's
// config is first read for this tab-open, before the first commit query. ---

export function gitGraphApplyOnLoadSelection(state: SettingsState, repoConfig: RepoConfig, headBranchName: string | null | undefined): void {
  if (repoConfig.onLoadShowSpecificBranches && repoConfig.onLoadShowSpecificBranches.length) {
    state.branchSelection = [...repoConfig.onLoadShowSpecificBranches];
  } else if (repoConfig.onLoadShowCheckedOutBranch && headBranchName) {
    state.branchSelection = [headBranchName];
  }
}

// --- Repo-committed external config summary, for the trust dialog ---

export function gitGraphSummarizeExternalConfig(parsed: unknown): Record<string, unknown> | null {
  if (!parsed || typeof parsed !== 'object') return null;
  const fields = GG_EXTERNAL_CONFIG_FIELDS.filter(key => key in (parsed as object));
  if (!fields.length) return null;
  // Flat shape, matching what gitGraphSummarizeTrustFields (git-graph-dialogs)
  // reads straight off its `summary` argument.
  return Object.fromEntries(fields.map(k => [k, (parsed as Record<string, unknown>)[k]]));
}

/**
 * getGitGraphRepoConfig() deliberately never reveals an untrusted file's
 * contents (that's the whole point of "not applied until trusted"), so
 * there's no signal in that endpoint's reply for "a file exists but isn't
 * trusted yet" vs. the ordinary case of no such file at all. The generic
 * project-file reader (already used by the Files tab, not something this
 * tab introduces) doubles as that missing signal here: it just reads bytes
 * within the repo folder with no opinion on trust.
 */
export async function gitGraphDetectExternalConfigSummary(repo: GgRepo): Promise<Record<string, unknown> | null> {
  const result = await gitGraphApi('readProjectFile', repo.path, GG_EXTERNAL_CONFIG_FILENAME);
  if (!result || !result.ok || typeof result.content !== 'string') return null;
  let parsed: unknown;
  try { parsed = JSON.parse(result.content); } catch { return null; }
  return gitGraphSummarizeExternalConfig(parsed);
}

export async function gitGraphMaybePromptTrust(project: GgProject, state: SettingsState, body: Body, repo: GgRepo | null | undefined): Promise<void> {
  if (!repo || !state.repoConfig || state.repoConfig.trustedExternalConfig) return;
  if (!state.trustPromptShownFor) state.trustPromptShownFor = new Set();
  if (state.trustPromptShownFor.has(repo.path)) return;
  state.trustPromptShownFor.add(repo.path);
  const summary = await gitGraphDetectExternalConfigSummary(repo);
  if (!summary) return;
  if (!pageDeps.gitGraphStillActive(project) || !body.isConnected || state.selectedRepo !== repo.path) return;
  const ctx = { projectId: project.id, folderPath: repo.path };
  const decision = await gitGraphOptionalDialog('gitGraphShowTrustRepoConfigDialog', ctx, summary);
  if (decision === null || decision === undefined) return; // dismissed without a decision; asked once, leave it
  await gitGraphApi('trustGitGraphRepoConfig', project.id, repo.path, !!decision);
  if (pageDeps.gitGraphStillActive(project) && body.isConnected) await pageDeps.gitGraphLoadGraph(project, state, body, { reset: true });
}

// --- Applying loaded RepoConfig / GlobalPrefs onto the tab's working state ---

export function gitGraphApplyRepoConfigToState(state: SettingsState, config: RepoConfig | null | undefined): void {
  if (!config) return;
  state.repoConfig = config;
  state.branchSelection = config.branchDropdownSelection || state.branchSelection;
  state.showRemoteBranches = config.showRemoteBranches !== undefined ? config.showRemoteBranches : state.showRemoteBranches;
  state.order = config.commitsOrder || state.order;
  state.firstParentOnly = !!config.onlyFollowFirstParent;
  state.muteMergeCommits = config.muteMergeCommits !== undefined ? config.muteMergeCommits : state.muteMergeCommits;
  state.muteNonAncestors = !!config.muteNonAncestors;
  state.columnWidths = config.columnWidths || state.columnWidths;
  state.includeReflogCommits = !!config.includeCommitsMentionedByReflogs;
  state.showTags = config.showTags !== undefined ? config.showTags : true;
  state.showStashesPref = config.showStashes !== undefined ? config.showStashes : true;
  state.showUncommittedChangesPref = config.showUncommittedChanges !== undefined ? config.showUncommittedChanges : true;
  // With several repositories shown, the primary's own slice follows it.
  const slice = state.slices && state.slices.get(state.selectedRepo as string);
  if (slice) gitGraphApplyRepoConfigToSlice(slice, config);
}

/**
 * The part of a repository's config that decides what its slice of a History
 * of several repositories asks git for. Order, first parent, Show Remote and
 * the column widths are shared by all the repositories shown, and stay the
 * primary's (gitGraphApplyRepoConfigToState).
 */
export function gitGraphApplyRepoConfigToSlice(slice: RepoSlice, config: RepoConfig | null | undefined): void {
  if (!config) return;
  slice.repoConfig = config;
  slice.branchSelection = config.branchDropdownSelection || slice.branchSelection;
  slice.showTags = config.showTags !== undefined ? config.showTags : true;
  slice.showStashesPref = config.showStashes !== undefined ? config.showStashes : true;
  slice.showUncommittedChangesPref = config.showUncommittedChanges !== undefined ? config.showUncommittedChanges : true;
  slice.includeReflogCommits = !!config.includeCommitsMentionedByReflogs;
}

export function gitGraphApplyGlobalPrefsToState(state: SettingsState, prefs: GlobalPrefs | null | undefined): void {
  if (!prefs) return;
  state.globalPrefs = prefs;
  state.dateFormat = prefs.dateFormat || state.dateFormat;
  state.dateType = prefs.dateType === 'commit' ? 'commit' : 'author';
  state.graphStyle = prefs.graphStyle || state.graphStyle;
  state.graphColours = prefs.graphColours || state.graphColours;
  state.columns = prefs.columnVisibility || state.columns;
  state.combineLocalAndRemote = prefs.combineLocalAndRemoteBranchLabels !== false;
  state.uncommittedChangesStyle = prefs.graphUncommittedChangesStyle || state.uncommittedChangesStyle;
  state.detailsLocation = (prefs.commitDetailsView && prefs.commitDetailsView.location) || state.detailsLocation;
  state.autoCenterDetails = !prefs.commitDetailsView || prefs.commitDetailsView.autoCenter !== false;
  state.fileViewType = prefs.fileViewType || state.fileViewType;
  state.compactFolders = prefs.compactFolders !== false;
  state.initialLoad = prefs.initialLoad || state.initialLoad;
  state.loadMore = prefs.loadMore || state.loadMore;
  state.loadMoreAutomatically = prefs.loadMoreAutomatically !== false;
  state.repositoryDropdownOrder = prefs.repositoryDropdownOrder || 'attachmentOrder';
  state.markdownRendering = prefs.markdownRendering !== false;
  state.referenceLabelAlignment = prefs.referenceLabelAlignment || 'normal';
  state.globalFetchAvatars = !!prefs.fetchAvatars;
}

/** Fetches RepoConfig + GlobalPrefs once, up front, and applies both before
 * the tab's very first commit query — this is what makes filter-affecting
 * fields (branch selection, order, mute rules, …) correct on the very first
 * paint of a freshly opened tab rather than only after a reload triggered by
 * whatever arrived late. Never rejects: a missing/erroring endpoint just
 * means the tab opens with its built-in defaults, exactly as before this
 * function existed. */
export async function gitGraphLoadInitialPreferences(project: GgProject, state: SettingsState, repo: GgRepo | null | undefined): Promise<void> {
  if (!repo) return;
  const [configResult, prefsResult] = await Promise.all([
    gitGraphApi('getGitGraphRepoConfig', project.id, repo.path).catch(() => null),
    gitGraphApi('getGitGraphGlobalPreferences').catch(() => null),
  ]);
  if (configResult && configResult.ok) gitGraphApplyRepoConfigToState(state, configResult.config);
  if (prefsResult && prefsResult.ok) gitGraphApplyGlobalPrefsToState(state, prefsResult.preferences);
  if (state.repoConfig) gitGraphApplyOnLoadSelection(state, state.repoConfig, null);
}

// --- Persisting a RepoConfig / GlobalPrefs patch, live ---

export function gitGraphSelectedRepo(state: SettingsState): GgRepo | undefined {
  return (state.repositories || []).find(r => r.path === state.selectedRepo);
}

export async function gitGraphPatchRepoConfig(project: GgProject, state: SettingsState, patch: Record<string, unknown>): Promise<ApiResult | null> {
  const repo = gitGraphSelectedRepo(state);
  if (!repo) return null;
  const result = await gitGraphApi('setGitGraphRepoConfig', project.id, repo.path, patch);
  if (result && result.ok) gitGraphApplyRepoConfigToState(state, result.config);
  return result;
}

/** A patch to the config of any repository shown: the primary's goes through gitGraphPatchRepoConfig, another one's lands on its slice. */
export async function gitGraphPatchRepoConfigFor(project: GgProject, state: SettingsState, path: string | null | undefined, patch: Record<string, unknown>): Promise<ApiResult | null> {
  if (!path || path === state.selectedRepo) return gitGraphPatchRepoConfig(project, state, patch);
  const result = await gitGraphApi('setGitGraphRepoConfig', project.id, path, patch);
  const slice = state.slices && state.slices.get(path);
  if (result && result.ok && slice) gitGraphApplyRepoConfigToSlice(slice, result.config);
  return result;
}

export async function gitGraphPatchGlobalPrefs(state: SettingsState, patch: Record<string, unknown>): Promise<ApiResult | null> {
  const result = await gitGraphApi('setGitGraphGlobalPreferences', patch);
  if (result && result.ok) gitGraphApplyGlobalPrefsToState(state, result.preferences);
  return result;
}

export async function gitGraphClearAvatarCache(project: GgProject, state: SettingsState, body: Body): Promise<void> {
  await gitGraphApi('clearGitGraphAvatarCache');
  if (state.avatarCache) state.avatarCache.clear();
  pageDeps.gitGraphPaint(project, state, body);
}

export async function gitGraphExportRepoConfig(project: GgProject, state: SettingsState, body: Body): Promise<void> {
  const repo = gitGraphSelectedRepo(state);
  if (!repo) return;
  const result = await gitGraphApi('exportGitGraphRepoConfig', project.id, repo.path);
  const banner = body.querySelector('#gg-settings-drawer');
  if (!banner) return;
  // A note at the end of the drawer (drawn inside the drawer's root).
  gitGraphAddDrawerNote(banner, {
    className: result && result.ok ? 'gg-dialog-hint' : 'gg-dialog-error',
    text: result && result.ok
      ? `Wrote ${GG_EXTERNAL_CONFIG_FILENAME} to the repository root.`
      : (result && result.error) || 'Exporting the repository configuration is not available in this build yet.',
  });
}

// --- Code Review ---
//
// Keyed by commit hash for a single commit, or a `from..to` range for a
// comparison — the Uncommitted Changes row alone has no key and is simply
// never eligible, matching the extension's own scoping.

export function gitGraphCodeReviewKeyFor(data: ReviewDetails | null | undefined): string | null {
  if (!data) return null;
  // The repository's own config holds the record, under the hashes git knows.
  const plain = (hash: string): string => pageDeps.gitGraphPlainHash(hash) as string;
  if (data.mode === 'compare' && data.fromHash && data.toHash) return `${plain(data.fromHash)}..${plain(data.toHash)}`;
  if (data.mode === 'single' && data.kind !== 'uncommitted' && data.hash) return plain(data.hash);
  return null;
}

/** The repository the open record belongs to (in a History of several, the row's), as the state-like view holding its config. */
export function gitGraphCodeReviewView(state: SettingsState): { repoConfig?: RepoConfig | null } {
  return pageDeps.gitGraphDetailsView(state as never) as { repoConfig?: RepoConfig | null };
}

export function gitGraphHydrateCodeReviewForDetails(state: SettingsState): void {
  const key = gitGraphCodeReviewKeyFor(state.detailsData);
  if (!key) { state.codeReview = null; return; }
  const config = gitGraphCodeReviewView(state).repoConfig;
  const record = config && config.codeReview && config.codeReview[key];
  state.codeReview = record
    ? { key, reviewedPaths: new Set(record.reviewedPaths || []), startedAt: record.startedAt }
    : null;
}

export async function gitGraphPersistCodeReview(project: GgProject, state: SettingsState, key: string, record: { reviewedPaths: string[]; startedAt?: number } | null): Promise<ApiResult | null> {
  const config = gitGraphCodeReviewView(state).repoConfig;
  const current = (config && config.codeReview) || {};
  const next = { ...current };
  if (record) next[key] = record; else delete next[key];
  const path = pageDeps.gitGraphDetailsRepoPath(state as never);
  return gitGraphPatchRepoConfigFor(project, state, path, { codeReview: next });
}

export async function gitGraphStartCodeReview(project: GgProject, state: SettingsState, body: Body): Promise<void> {
  const key = gitGraphCodeReviewKeyFor(state.detailsData);
  if (!key) return;
  const startedAt = Date.now();
  state.codeReview = { key, reviewedPaths: new Set(), startedAt };
  await gitGraphPersistCodeReview(project, state, key, { reviewedPaths: [], startedAt });
  pageDeps.gitGraphPaintDetailsOnly(project, state, body);
}

export async function gitGraphEndCodeReview(project: GgProject, state: SettingsState, body: Body): Promise<void> {
  if (!state.codeReview) return;
  const key = state.codeReview.key;
  state.codeReview = null;
  await gitGraphPersistCodeReview(project, state, key, null);
  pageDeps.gitGraphPaintDetailsOnly(project, state, body);
}

export async function gitGraphSetFileReviewed(project: GgProject, state: SettingsState, body: Body, filePath: string, reviewed: boolean): Promise<void> {
  if (!state.codeReview || !filePath) return;
  if (reviewed) state.codeReview.reviewedPaths.add(filePath); else state.codeReview.reviewedPaths.delete(filePath);
  await gitGraphPersistCodeReview(project, state, state.codeReview.key, {
    reviewedPaths: [...state.codeReview.reviewedPaths], startedAt: state.codeReview.startedAt,
  });
  pageDeps.gitGraphPaintDetailsOnly(project, state, body);
}

/** Auto-un-bolds a file the moment its diff/content is viewed — a
 * no-op whenever no review is active on the open commit/comparison. */
export function gitGraphMarkFileReviewedIfActive(project: GgProject, state: SettingsState, body: Body, filePath: string): void {
  if (state.codeReview && filePath && !state.codeReview.reviewedPaths.has(filePath)) {
    void gitGraphSetFileReviewed(project, state, body, filePath, true);
  }
}

export function gitGraphWireCodeReviewControls(project: GgProject, state: SettingsState, body: Body, container: ParentNode): void {
  const btn = container.querySelector<HTMLElement>('#gg-code-review-toggle');
  if (!btn) return;
  btn.onclick = () => {
    if (state.codeReview) void gitGraphEndCodeReview(project, state, body);
    else void gitGraphStartCodeReview(project, state, body);
  };
}

// --- Repository Settings drawer ---

/** The drawer's title and open tab. */
export function gitGraphSettingsHeaderProps(state: SettingsState): { title: string; tab: string } {
  const tab = state.settingsTab || 'repository';
  // These settings are the primary repository's: with several shown, the title says which.
  const repo = pageDeps.gitGraphIsMulti(state as never) ? gitGraphSelectedRepo(state) : null;
  const title = repo ? `Repository Settings: ${pathBasename(repo.path) || repo.path}` : 'Repository Settings';
  return { title, tab };
}

/** What the Repository Settings panel shows. */
export function gitGraphRepositorySettingsProps(state: SettingsState, repo: GgRepo): RepositorySettingsProps {
  const icon = (name: string, size: number): string => pageDeps.gitGraphIcon(name, size);
  return { config: state.repoConfig || {}, remotes: state.remotes || [], placeholder: pathBasename(repo.path) || repo.path, icon };
}

export function gitGraphAdvancedPrefsJson(prefs: GlobalPrefs): string {
  return JSON.stringify({
    dialogDefaults: prefs.dialogDefaults,
    contextMenuActionsVisibility: prefs.contextMenuActionsVisibility,
    customBranchGlobPatterns: prefs.customBranchGlobPatterns,
    customPullRequestProviders: prefs.customPullRequestProviders,
    customEmojiShortcodeMappings: prefs.customEmojiShortcodeMappings,
  }, null, 2);
}

/** What the Global Preferences panel shows. */
export function gitGraphGlobalPreferencesProps(state: SettingsState): { prefs: GlobalPrefsView; advancedJson: string } {
  const prefs = state.globalPrefs || {};
  return { prefs, advancedJson: gitGraphAdvancedPrefsJson(prefs) };
}

export function gitGraphRenderSettingsDrawer(project: GgProject, state: SettingsState, body: Body): void {
  const drawer = body.querySelector<HTMLElement>('#gg-settings-drawer');
  if (!drawer) return;
  const repo = gitGraphSelectedRepo(state);
  // The drawer's own element (drawn by the tab's root, not by this one): shown and placed here (the tab's state).
  gitGraphHostStyle(drawer, { display: 'block' });
  // Under the toolbar, which the repository tabs push down when the project
  // has more than one, and 12px clear of the tab's bottom like its right side:
  // a drawer that ran past the tab made the whole tab scroll, under the status bar.
  const toolbar = body.querySelector<HTMLElement>('.gg-toolbar');
  if (toolbar) {
    const top = toolbar.offsetTop + toolbar.offsetHeight + 6;
    gitGraphHostStyle(drawer, { top: `${top}px`, maxHeight: `calc(100% - ${top + 12}px)` });
  }
  const tab = state.settingsTab || 'repository';
  const panel: DrawerPanel = tab === 'global'
    ? { kind: 'global', ...gitGraphGlobalPreferencesProps(state) }
    : repo ? { kind: 'repository', props: gitGraphRepositorySettingsProps(state, repo) } : { kind: 'none' };
  // The notes of the last draw go (an export note, a parse error); the controls stay and are put back to what the draw says.
  gitGraphResetDrawerNotes(drawer);
  gitGraphDraw(drawer, createElement(SettingsDrawerContent, { host: drawer, ...gitGraphSettingsHeaderProps(state), panel }), {
    keep: true, ctx: { project: project as unknown as GgDrawProject, state: state as unknown as GgDrawState, body },
  });
}

/** What the drawer's handlers act on: the tab's project, state and body, as this file knows them. */
export function gitGraphSettingsActionContext(ctx: GgDraw): { project: GgProject; state: SettingsState; body: Body } {
  return { project: ctx.project as unknown as GgProject, state: ctx.state as unknown as SettingsState, body: ctx.body };
}

/** The × of the drawer. */
export function gitGraphSettingsClose(project: GgProject, state: SettingsState, body: Body): void {
  pageDeps.gitGraphToggleSettings(project, state, body);
}

/** A tab of the drawer: the drawer is drawn again on it. */
export function gitGraphSettingsTab(project: GgProject, state: SettingsState, body: Body, tab: string | undefined): void {
  state.settingsTab = tab;
  gitGraphRenderSettingsDrawer(project, state, body);
}

// The drawer's components call these from their own handlers; the wire
// functions below (kept for the legacy names, and for markup that is not drawn
// by the drawer's root) attach the same actions to the controls they are given.

export interface RepositoryActions {
  displayName(value: string): void;
  addRemote(): void;
  editRemote(name: string): void;
  deleteRemote(name: string): void;
  fetchRemote(name: string): void;
  remoteVisible(name: string, checked: boolean): void;
  userDetails(): void;
  issueLinking(): void;
  pullRequestConfig(): void;
  exportConfig(): void;
  clearAvatars(): void;
  /** A toggle that is only persisted. */
  displayToggle(key: string, checked: boolean): void;
  /** A toggle that also drives the next commit-graph query. */
  reloadToggle(repoConfigKey: string, stateKey: string, checked: boolean): void;
  muteMergeCommits(checked: boolean): void;
  muteNonAncestors(checked: boolean): void;
  order(value: string): void;
  onLoadSpecific(value: string): void;
  fetchAvatars(value: string): void;
}

export function gitGraphRepositoryActions(project: GgProject, state: SettingsState, body: Body, repo: GgRepo): RepositoryActions {
  const reloadDrawer = () => gitGraphRenderSettingsDrawer(project, state, body);
  const ctxBase = {
    projectId: project.id, folderPath: repo.path, refresh: () => pageDeps.gitGraphLoadGraph(project, state, body, { reset: true }),
    remotes: state.remotes || [], defaultBranch: state.headBranchName || 'main',
    customProviders: (state.globalPrefs && state.globalPrefs.customPullRequestProviders) || [],
    sampleSubjects: (state.rawCommits || []).slice(0, 40).map(c => c.subject),
  };
  const dialog = (name: string, ...args: unknown[]) => gitGraphOptionalDialog(name, ...args) as Promise<unknown>;
  const remoteOf = (name: string) => (state.remotes || []).find(r => r.name === name);
  return {
    displayName: (value) => { gitGraphPatchRepoConfig(project, state, { customDisplayName: value.trim() || null }).then(reloadDrawer); },
    addRemote: () => { dialog('gitGraphShowAddRemoteDialog', ctxBase).then(reloadDrawer); },
    editRemote: (name) => { dialog('gitGraphShowEditRemoteDialog', ctxBase, remoteOf(name)).then(reloadDrawer); },
    deleteRemote: (name) => { dialog('gitGraphShowDeleteRemoteDialog', ctxBase, remoteOf(name)).then(reloadDrawer); },
    fetchRemote: (name) => { dialog('gitGraphShowFetchRemoteDialog', ctxBase, remoteOf(name)).then(reloadDrawer); },
    remoteVisible: (name, checked) => {
      const current: Record<string, boolean> = { ...(state.repoConfig && state.repoConfig.perRemoteVisibility) };
      current[name] = checked;
      void gitGraphPatchRepoConfig(project, state, { perRemoteVisibility: current });
    },
    userDetails: () => {
      gitGraphApi('getGitGraphUserDetails', project.id, repo.path)
        .then(r => dialog('gitGraphShowUserDetailsDialog', ctxBase, (r && r.ok) ? r.details : null))
        .then(reloadDrawer);
    },
    // Issue Linking / Pull Request Creation are pure configuration dialogs
    //: they resolve the new
    // value for *this* caller to persist, rather than calling
    // runGitGraphAction themselves the way every mutating dialog above does.
    issueLinking: () => {
      dialog('gitGraphShowIssueLinkingDialog', ctxBase, state.repoConfig && state.repoConfig.issueLinking)
        .then((result) => { const r = result as { regex?: string; url?: string; useGlobally?: boolean } | null; return r && gitGraphPatchRepoConfig(project, state, { issueLinking: { regex: r.regex, url: r.url, useGlobally: r.useGlobally } }); })
        .then(reloadDrawer);
    },
    pullRequestConfig: () => {
      dialog('gitGraphShowPullRequestConfigDialog', ctxBase, state.repoConfig && state.repoConfig.pullRequestProvider)
        .then(result => result && gitGraphPatchRepoConfig(project, state, { pullRequestProvider: result }))
        .then(reloadDrawer);
    },
    exportConfig: () => { void gitGraphExportRepoConfig(project, state, body); },
    clearAvatars: () => { gitGraphClearAvatarCache(project, state, body).then(reloadDrawer); },
    displayToggle: (key, checked) => { void gitGraphPatchRepoConfig(project, state, { [key]: checked }); },
    // The toggles below also drive the very next commit-graph query (or, for
    // "Show Uncommitted Changes", what gitGraphLoadGraph keeps from the reply
    // it already has). Each one sets its mirrored `state.*` field synchronously
    // — not only via the RepoConfig round trip, which wouldn't resolve until
    // after the reload below already read the (still-stale) old value — then
    // persists and reloads.
    reloadToggle: (repoConfigKey, stateKey, checked) => {
      state[stateKey] = checked;
      void gitGraphPatchRepoConfig(project, state, { [repoConfigKey]: checked });
      void pageDeps.gitGraphLoadGraph(project, state, body, { reset: true });
    },
    // Mute rules affect rendering only (no query re-fetch needed), so they get
    // an immediate repaint instead of the plain-persist-only handling above.
    muteMergeCommits: (checked) => { void gitGraphPatchRepoConfig(project, state, { muteMergeCommits: checked }); state.muteMergeCommits = checked; pageDeps.gitGraphPaint(project, state, body); },
    muteNonAncestors: (checked) => { void gitGraphPatchRepoConfig(project, state, { muteNonAncestors: checked }); state.muteNonAncestors = checked; pageDeps.gitGraphPaint(project, state, body); },
    order: (value) => { void gitGraphPatchRepoConfig(project, state, { commitsOrder: value }); state.order = value; void pageDeps.gitGraphLoadGraph(project, state, body, { reset: true }); },
    onLoadSpecific: (value) => {
      const list = value.split(',').map(s => s.trim()).filter(Boolean);
      void gitGraphPatchRepoConfig(project, state, { onLoadShowSpecificBranches: list });
    },
    fetchAvatars: (value) => {
      const fetched = value === 'on' ? true : value === 'off' ? false : null;
      gitGraphPatchRepoConfig(project, state, { fetchAvatars: fetched }).then(() => pageDeps.gitGraphPaint(project, state, body));
    },
  };
}

export interface GlobalActions {
  /** Persists a patch of the global preferences, then repaints. */
  patch(partial: Record<string, unknown>): Promise<unknown>;
  colours(value: string): void;
  column(name: 'date' | 'author' | 'commit', checked: boolean): void;
  commitDetails(field: 'location' | 'autoCenter', value: string | boolean): void;
  /** A number of at least 1; `fallback` when the text is not one. */
  count(key: string, value: string, fallback: number): void;
  clearAvatars(): void;
  /** The Advanced JSON: a parse error is kept under the textarea (its first message), a good one is saved. */
  saveAdvanced(drawer: Element, text: string): void;
}

export function gitGraphGlobalActions(project: GgProject, state: SettingsState, body: Body): GlobalActions {
  // Every field here is a render-time preference (date/graph/column/label/
  // markdown/accessibility/file-view/details-panel choices), so one repaint
  // after the round trip resolves is what "apply live" means for all of them
  // — none needs a fresh commit-graph query the way a RepoConfig filter does.
  const patch = (partial: Record<string, unknown>) => gitGraphPatchGlobalPrefs(state, partial).then(() => pageDeps.gitGraphPaint(project, state, body));
  return {
    patch,
    colours: (value) => {
      const lines = value.split('\n').map(s => s.trim()).filter(Boolean);
      if (lines.length) void patch({ graphColours: lines });
    },
    column: (name, checked) => { void patch({ columnVisibility: { ...(state.globalPrefs && state.globalPrefs.columnVisibility), [name]: checked } }); },
    commitDetails: (field, value) => { void patch({ commitDetailsView: { ...(state.globalPrefs && state.globalPrefs.commitDetailsView), [field]: value } }); },
    count: (key, value, fallback) => { void patch({ [key]: Math.max(1, Number(value) || fallback) }); },
    clearAvatars: () => { gitGraphApi('clearGitGraphAvatarCache').then(() => { if (state.avatarCache) state.avatarCache.clear(); }); },
    saveAdvanced: (drawer, text) => {
      const hadError = gitGraphAdvancedError(drawer) !== null;
      try {
        const parsed = JSON.parse(text) as Record<string, unknown>;
        void patch(parsed);
        if (hadError) gitGraphSetAdvancedError(drawer, null);
      } catch (err) {
        // The error under the textarea (drawn by the drawer's root) keeps its first message.
        if (gitGraphAdvancedError(drawer) === null) gitGraphSetAdvancedError(drawer, `Could not parse: ${(err as Error).message}`);
      }
    },
  };
}

// --- Wiring controls by hand ---
//
// The drawer's own components handle their events. These put the same actions
// on the controls of markup something else drew (a test's hand-made drawer).

export function gitGraphWireSettingsDrawer(project: GgProject, state: SettingsState, body: Body, drawer: HTMLElement, repo: GgRepo | undefined): void {
  (drawer.querySelector('#gg-settings-close') as HTMLElement).onclick = () => gitGraphSettingsClose(project, state, body);
  drawer.querySelectorAll<HTMLElement>('.gg-settings-tab').forEach((tabBtn) => {
    tabBtn.onclick = () => gitGraphSettingsTab(project, state, body, tabBtn.dataset.tab);
  });
  if (state.settingsTab === 'global') gitGraphWireGlobalPreferences(project, state, body, drawer);
  else if (repo) gitGraphWireRepositorySettings(project, state, body, drawer, repo);
}

/** A control of the drawer (an error when it is missing, as using the missing element was). */
const control = <T extends HTMLElement = HTMLInputElement>(drawer: ParentNode, selector: string): T => drawer.querySelector(selector) as T;

export function gitGraphWireRepositorySettings(project: GgProject, state: SettingsState, body: Body, drawer: HTMLElement, repo: GgRepo): void {
  const act = gitGraphRepositoryActions(project, state, body, repo);

  const nameInput = control(drawer, '#gg-setting-display-name');
  nameInput.onchange = () => act.displayName(nameInput.value);

  control<HTMLElement>(drawer, '#gg-remote-add').onclick = () => act.addRemote();
  drawer.querySelectorAll<HTMLElement>('.gg-remote-edit').forEach((btn) => { btn.onclick = () => act.editRemote(btn.dataset.remote as string); });
  drawer.querySelectorAll<HTMLElement>('.gg-remote-delete').forEach((btn) => { btn.onclick = () => act.deleteRemote(btn.dataset.remote as string); });
  drawer.querySelectorAll<HTMLElement>('.gg-remote-fetch').forEach((btn) => { btn.onclick = () => act.fetchRemote(btn.dataset.remote as string); });
  drawer.querySelectorAll<HTMLInputElement>('.gg-remote-visible').forEach((cb) => {
    cb.onchange = () => act.remoteVisible(cb.dataset.remote as string, cb.checked);
  });

  control<HTMLElement>(drawer, '#gg-user-details-btn').onclick = () => act.userDetails();
  control<HTMLElement>(drawer, '#gg-issue-linking-btn').onclick = () => act.issueLinking();
  control<HTMLElement>(drawer, '#gg-pr-config-btn').onclick = () => act.pullRequestConfig();
  control<HTMLElement>(drawer, '#gg-export-config-btn').onclick = () => act.exportConfig();
  control<HTMLElement>(drawer, '#gg-clear-avatar-cache-btn').onclick = () => act.clearAvatars();

  const displayToggle = (id: string, key: string) => {
    const el = control(drawer, id);
    el.onchange = () => act.displayToggle(key, el.checked);
  };
  displayToggle('#gg-setting-show-remote-heads', 'showRemoteHeads');
  displayToggle('#gg-setting-show-tag-only', 'showCommitsOnlyReferencedByTags');
  displayToggle('#gg-setting-show-untracked', 'showUntrackedFiles');
  displayToggle('#gg-setting-mailmap', 'useMailmap');
  displayToggle('#gg-setting-sign-commits', 'signCommits');
  displayToggle('#gg-setting-sign-tags', 'signTags');
  displayToggle('#gg-setting-signature-status', 'showSignatureStatus');
  displayToggle('#gg-setting-onload-scroll', 'onLoadScrollToHead');
  displayToggle('#gg-setting-onload-checked-out', 'onLoadShowCheckedOutBranch');
  displayToggle('#gg-setting-fetch-prune', 'fetchAndPrune');
  displayToggle('#gg-setting-fetch-prune-tags', 'fetchAndPruneTags');

  const reloadToggle = (id: string, repoConfigKey: string, stateKey: string) => {
    const el = control(drawer, id);
    el.onchange = () => act.reloadToggle(repoConfigKey, stateKey, el.checked);
  };
  reloadToggle('#gg-setting-show-remote', 'showRemoteBranches', 'showRemoteBranches');
  reloadToggle('#gg-setting-show-stashes', 'showStashes', 'showStashesPref');
  reloadToggle('#gg-setting-show-tags', 'showTags', 'showTags');
  reloadToggle('#gg-setting-first-parent', 'onlyFollowFirstParent', 'firstParentOnly');
  reloadToggle('#gg-setting-reflogs', 'includeCommitsMentionedByReflogs', 'includeReflogCommits');
  reloadToggle('#gg-setting-show-uncommitted', 'showUncommittedChanges', 'showUncommittedChangesPref');
  const mergeBox = control(drawer, '#gg-setting-mute-merge');
  mergeBox.onchange = () => act.muteMergeCommits(mergeBox.checked);
  const ancestorBox = control(drawer, '#gg-setting-mute-non-ancestor');
  ancestorBox.onchange = () => act.muteNonAncestors(ancestorBox.checked);

  const orderSelect = control(drawer, '#gg-setting-order');
  orderSelect.onchange = () => act.order(orderSelect.value);
  const specific = control(drawer, '#gg-setting-onload-specific');
  specific.onchange = () => act.onLoadSpecific(specific.value);
  const avatars = control(drawer, '#gg-setting-fetch-avatars');
  avatars.onchange = () => act.fetchAvatars(avatars.value);
}

export function gitGraphWireGlobalPreferences(project: GgProject, state: SettingsState, body: Body, drawer: HTMLElement): void {
  const act = gitGraphGlobalActions(project, state, body);
  const on = (id: string, handler: (el: HTMLInputElement) => unknown) => { const el = control(drawer, id); el.onchange = () => handler(el); };
  const value = (id: string, key: string) => on(id, el => act.patch({ [key]: el.value }));
  const checked = (id: string, key: string) => on(id, el => act.patch({ [key]: el.checked }));
  value('#gg-pref-date-format', 'dateFormat');
  value('#gg-pref-date-type', 'dateType');
  value('#gg-pref-graph-style', 'graphStyle');
  value('#gg-pref-uncommitted-style', 'graphUncommittedChangesStyle');
  on('#gg-pref-colours', el => act.colours(el.value));
  on('#gg-pref-col-date', el => act.column('date', el.checked));
  on('#gg-pref-col-author', el => act.column('author', el.checked));
  on('#gg-pref-col-commit', el => act.column('commit', el.checked));
  value('#gg-pref-ref-alignment', 'referenceLabelAlignment');
  checked('#gg-pref-combine-labels', 'combineLocalAndRemoteBranchLabels');
  checked('#gg-pref-markdown', 'markdownRendering');
  on('#gg-pref-details-location', el => act.commitDetails('location', el.value));
  on('#gg-pref-auto-center', el => act.commitDetails('autoCenter', el.checked));
  value('#gg-pref-file-view', 'fileViewType');
  checked('#gg-pref-compact-folders', 'compactFolders');
  on('#gg-pref-initial-load', el => act.count('initialLoad', el.value, 300));
  on('#gg-pref-load-more', el => act.count('loadMore', el.value, 100));
  checked('#gg-pref-load-more-auto', 'loadMoreAutomatically');
  checked('#gg-pref-fetch-avatars', 'fetchAvatars');
  value('#gg-pref-dropdown-order', 'repositoryDropdownOrder');
  const clearBtn = drawer.querySelector<HTMLElement>('#gg-clear-avatar-cache-btn-global');
  if (clearBtn) clearBtn.onclick = () => act.clearAvatars();

  control<HTMLElement>(drawer, '#gg-pref-advanced-save').onclick = () => {
    act.saveAdvanced(drawer, control<HTMLTextAreaElement>(drawer, '#gg-pref-advanced').value);
  };
}
