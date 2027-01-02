// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph tab's context menus: the dispatch to git-graph-menus.js, the
// branch and tag selections, the ctx object the menu builders read, the
// repository a right-click is about, and double-click. Ported 1:1 from
// project-git-graph-view.js (the menu builders themselves stay legacy and are
// found by name when called).
import type { GgCtx, GgDetailsData, GgRepo, GgState } from './types';
import type { GgTargetData } from './helpers';
import { gitGraphReadTargetData } from './helpers';
import { gitGraphPlainHash, gitGraphRefName, gitGraphRepoKey, gitGraphSplitKey } from './render';
import type { GgView } from './state';
import { gitGraphApi, gitGraphDetailsRepo, gitGraphIsMulti, gitGraphPrimaryRepo, gitGraphRepoTag, gitGraphRowRepo, gitGraphRowView, gitGraphSaveUiPrefs, gitGraphViewByPath } from './state';
import { pageDeps } from './page-deps';
import { branchNameOf } from '../../../../shared/src/git-graph-branch-name';
import { splitVcsId } from '../../../../shared/src/vcs-id';
import { fieldsIn } from '../../../common/unknown-values';
import { present } from '../../../common/present';
import { maybe } from '../../../common/maybe';
import { openBranch } from '../git-changes/branch-asked';
import { gitGraphCompareBase, gitGraphCompareWithSelected, gitGraphSetSelecting, gitGraphToggleChecked } from './table';
import { gitGraphOpenFileDiff, gitGraphOpenUncommittedWindow, gitGraphViewFileAtRevision } from './details';

/** The ctx object git-graph-menus.js's gitGraphBuild*Menu functions read (see that file's own header comment for the contract). */
export type GgMenuCtx = Record<string, unknown>;

/** What a menu item's file carries (the open record's file). */
interface GgMenuFile {
  path: string;
  absolutePath?: string;
  [key: string]: unknown;
}

type MenuBuilderName = Extract<keyof typeof pageDeps, `gitGraphBuild${string}Menu`>;

/** kind -> which of git-graph-menus.js's real gitGraphBuild*Menu functions to call. */
export const GG_MENU_BUILDERS: Record<string, MenuBuilderName> = {
  commit: 'gitGraphBuildCommitMenu',
  uncommitted: 'gitGraphBuildUncommittedMenu',
  branch: 'gitGraphBuildLocalBranchMenu',
  'remote-branch': 'gitGraphBuildRemoteBranchMenu',
  tag: 'gitGraphBuildTagMenu',
  stash: 'gitGraphBuildStashMenu',
  file: 'gitGraphBuildFileMenu',
  'column-header': 'gitGraphBuildColumnHeaderMenu',
  link: 'gitGraphBuildLinkMenu',
};

const menuBuilderOf = (kind: string): MenuBuilderName | undefined => GG_MENU_BUILDERS[kind];

/**
 * Own fallback dispatch, used only when git-graph-menus.js's real
 * `gitGraphShowContextMenu(el, ctx, position)` (which does the same
 * data-gg-* routing plus the combined-pill dual-hit-region case) has not
 * been loaded — keeps this tab's own logic working (and its own tests
 * self-sufficient) even without that file present.
 */
export function gitGraphDispatchContextMenu(el: Element, ctx: GgMenuCtx, position: unknown, target?: GgTargetData | null): boolean {
  const data = target || gitGraphReadTargetData(el);
  if (!data) return false;
  const builderName = data.kind === 'branch' && data.refType === 'remote' ? GG_MENU_BUILDERS['remote-branch'] : menuBuilderOf(String(data.kind));
  const builder = builderName ? pageDeps[builderName] : null;
  if (typeof builder !== 'function') return false; // a kind with no menu
  pageDeps.showContextMenu(builder(ctx), position);
  return true;
}

/** Every branch the dropdown lists for a repository: `state` is the state, or a slice. */
export function gitGraphAllBranchKeys(state: GgView): string[] {
  const heads = ((state.refs && state.refs.heads) || []).map((h) => h.name);
  const visibleRemotes = pageDeps.gitGraphVisibleRemotes((state.refs && state.refs.remotes) || [], state.repoConfig && state.repoConfig.perRemoteVisibility);
  const remotes = visibleRemotes.map((r) => `${r.remote}/${r.name}`);
  return [...heads, ...remotes];
}

/**
 * Every branch or tag of a repository (`names`) taken in: 'all', which also
 * takes the ones to come. With no branch selected the tags are named instead:
 * 'all' only puts their labels on the commits the branches reach.
 */
export function gitGraphEverySelected(view: GgView, tab: string, names: string[]): 'all' | string[] {
  return tab === 'tags' && Array.isArray(view.branchSelection) && !view.branchSelection.length ? [...names] : 'all';
}

/** `path`: the repository the branch is of, when several are shown (its slice holds the selection). */
export function gitGraphToggleBranchKey({ project, state, body }: GgCtx, key: string, select: boolean, path?: string | null): void {
  const slice = path && gitGraphIsMulti(state) ? state.slices.get(path) : null;
  const view = slice || state;
  const current = view.branchSelection === 'all' ? new Set(gitGraphAllBranchKeys(view)) : new Set(view.branchSelection);
  if (select) current.add(key);
  else current.delete(key);
  if (slice) {
    void gitGraphCommitSelections({ project, state, body }, 'branches', [{ path: String(path), next: [...current] }]);
    return;
  }
  state.branchSelection = [...current];
  gitGraphSaveUiPrefs(project.id, state);
  void pageDeps.gitGraphPatchRepoConfig(project, state, { branchDropdownSelection: state.branchSelection });
  void pageDeps.gitGraphLoadGraph(project, state, body, { reset: true });
}

/**
 * New branch or tag selections for repositories of a History of several: each
 * lands on its slice (and on the state's own fields for the primary), is
 * remembered, and the repositories that changed are read again.
 * tab: 'branches' | 'tags'; changes: [{ path, next }].
 */
export function gitGraphCommitSelections({ project, state, body }: GgCtx, tab: 'branches' | 'tags', changes: { path: string; next: string | string[] }[]): Promise<void> {
  const field = tab === 'tags' ? 'tagSelection' : 'branchSelection';
  for (const { path, next } of changes) {
    const slice = state.slices.get(path);
    if (slice) slice[field] = next;
    if (path === state.selectedRepo) state[field] = next;
    if (field === 'branchSelection') void pageDeps.gitGraphPatchRepoConfigFor(project, state, path, { branchDropdownSelection: next });
  }
  gitGraphSaveUiPrefs(project.id, state);
  if (changes.length === 1) return pageDeps.gitGraphReloadSlice({ project, state, body }, present(changes[0], 'repository changed').path, {});
  return pageDeps.gitGraphLoadGraph(project, state, body, { reset: true });
}

export function gitGraphDefaultRemoteName(remotes: { name: string }[] | null | undefined): string | null {
  if (!remotes || !remotes.length) return null;
  return (remotes.find((r) => r.name === 'origin') || present(remotes[0], 'first remote')).name;
}

export function gitGraphRemoteBranchesByLocalName(refs: { remotes?: { name: string }[] } | null | undefined): Record<string, { name: string }[]> {
  const map: Record<string, { name: string }[]> = {};
  for (const remote of (refs && refs.remotes) || []) {
    const named = map[remote.name] ?? [];
    map[remote.name] = named;
    named.push(remote);
  }
  return map;
}

/** Whether the record's side of a file is the working tree: Uncommitted Changes, or a comparison with them. */
function isWorkingTreeSide(data: Partial<GgDetailsData>): boolean {
  return (data.mode === 'single' && data.kind === 'uncommitted') || (data.mode === 'compare' && gitGraphPlainHash(data.toHash) === '#uncommitted');
}

/** The commit a file of the record can be reset to: only the record of one commit of the History has one. */
function historicalRevision(data: Partial<GgDetailsData>): GgMenuCtx {
  const isSingleHistorical = data.mode === 'single' && data.kind !== 'uncommitted';
  return {
    isHistoricalSingleCommit: isSingleHistorical,
    revisionHash: isSingleHistorical ? gitGraphPlainHash(data.hash) : null,
    revisionShortHash: isSingleHistorical ? data.commit && data.commit.shortHash : null,
  };
}

/** Builds the file-menu target object git-graph-menus.js's gitGraphBuildFileMenu expects. */
export function gitGraphBuildFileCtx(state: GgState, filePath: string | null): GgMenuCtx {
  const data: Partial<GgDetailsData> = state.detailsData || {}; // the open record
  const file = (data.files || []).find((f) => f.path === filePath) || { path: filePath, status: 'modified' };
  const repo = gitGraphDetailsRepo(state);
  return {
    path: file.path,
    relativePath: file.path,
    absolutePath: repo ? `${repo.path}/${String(file.path)}` : file.path,
    status: file.status,
    existsOnDisk: file.status !== 'deleted',
    isWorkingTreeSide: isWorkingTreeSide(data),
    ...historicalRevision(data),
  };
}

/** The one field a target gives the menus' ctx, or none; `view` is the data of the repository it is of. */
type GgTargetEntries = (target: GgTargetData, state: GgState, view: GgView) => GgMenuCtx;

/** A commit's row, its hashes plain as git knows them; nothing when the row is not loaded. */
function commitEntries(target: GgTargetData, state: GgState, view: GgView): GgMenuCtx {
  const plain = gitGraphPlainHash<string>;
  const row = state.rows.find((r) => r.hash === target.hash);
  if (!row) return {};
  const children = ((state.childrenByHash && state.childrenByHash.get(row.hash)) || []).map((c) => ({ hash: plain(c.hash), parents: (maybe(c.parents) || []).map(plain) }));
  // The rows keep their keys (with the repository's tag when several are shown): the rule only matches them to each other.
  const branchName = branchNameOf(state.rows, row.hash, view.headBranchName);
  return { commit: { hash: plain(row.hash), shortHash: row.shortHash, subject: row.subject, parents: (row.parents || []).map(plain), children }, ...(branchName && { branchName }) };
}

function remoteBranchEntries(target: GgTargetData): GgMenuCtx {
  return { remoteBranch: { remote: target.remote, name: target.refName, hash: gitGraphPlainHash(target.hash) } };
}

/** A branch pill: local, unless it says it is a remote's. */
function branchEntries(target: GgTargetData): GgMenuCtx {
  if (target.refType === 'remote') return remoteBranchEntries(target);
  return { localBranch: { name: target.refName, hash: gitGraphPlainHash(target.hash) } };
}

function tagEntries(target: GgTargetData, _state: GgState, view: GgView): GgMenuCtx {
  const known = ((view.refs && view.refs.tags) || []).find((t) => t.name === target.refName);
  return { tag: { name: target.refName, hash: gitGraphPlainHash(target.hash), annotated: !!(known && known.annotated) } };
}

function stashEntries(target: GgTargetData, _state: GgState, view: GgView): GgMenuCtx {
  const stash = (view.stashes || []).find((s) => s.hash === gitGraphPlainHash(target.hash));
  if (!stash) return { stash: { hash: gitGraphPlainHash(target.hash) } };
  return { stash: { hash: stash.hash, index: stash.index, branch: stash.branch, message: stash.message, ...(typeof stash.ref === 'string' && { ref: stash.ref }) } };
}

function linkEntries(target: GgTargetData): GgMenuCtx {
  const el = maybe(target.el);
  return { link: { url: (el && (el.getAttribute('href') || fieldsIn(el).href)) || '' } };
}

const TARGET_ENTRIES = new Map<string | null, GgTargetEntries>([
  ['commit', commitEntries],
  ['uncommitted', commitEntries],
  ['branch', branchEntries],
  ['remote-branch', remoteBranchEntries],
  ['tag', tagEntries],
  ['stash', stashEntries],
  ['file', (target, state) => ({ file: gitGraphBuildFileCtx(state, target.filePath) })],
  ['column-header', (_target, state) => ({ columnHeader: { columnVisibility: state.columns, commitsOrder: state.order } })],
  ['link', linkEntries],
]);

/**
 * Fills in the one target-specific field (commit/localBranch/remoteBranch/tag/stash/file/columnHeader/link) git-graph-menus.js's ctx contract expects, from the frozen data-gg-* attributes.
 * The menus and git speak plain hashes: with several repositories shown the
 * rows' keys are turned back into them, and `view` is the repository's data
 * (its slice) the refs and stashes are read from.
 */
export function gitGraphPopulateTargetField(ctx: GgMenuCtx, state: GgState, target: GgTargetData | null | undefined, view: GgView = state): void {
  if (!target) return;
  const entries = TARGET_ENTRIES.get(target.kind);
  if (entries) Object.assign(ctx, entries(target, state, view));
}

/** The repository the menu is about: its data (its slice with several shown) and what makes a plain hash its rows' key. */
interface GgMenuRepo {
  repo: GgRepo;
  view: GgView;
  multi: boolean;
  tag: string | null;
  keyOf: (hash: string | undefined) => string | undefined;
}

function menuRepoOf(state: GgState, repo: GgRepo): GgMenuRepo {
  // With several repositories shown, everything about the repository (refs,
  // remotes, config, HEAD) is its slice's, and the menus get plain hashes.
  const view = gitGraphViewByPath(state, repo.path);
  const multi = view !== state;
  const tag = multi ? gitGraphRepoTag(state, repo.path) : null;
  return { repo, view, multi, tag, keyOf: (hash) => (tag ? gitGraphRepoKey(tag, hash) : hash) };
}

function menuRepoEntries({ project, state, body }: GgCtx, { repo, multi }: GgMenuRepo): GgMenuCtx {
  return {
    projectId: project.id,
    folderPath: repo.path,
    refresh: multi ? () => pageDeps.gitGraphReloadSlice({ project, state, body }, repo.path, { keepScroll: true }) : () => pageDeps.gitGraphLoadGraph(project, state, body, { reset: true }),
    onActionError: (message: string) => {
      state.error = message;
      pageDeps.gitGraphPaint(project, state, body);
    },
  };
}

function menuRefEntries(view: GgView): GgMenuCtx {
  return {
    head: { hash: view.headHash || null, branch: view.headBranchName || null },
    remotes: maybe(view.remotes) || [],
    localBranches: ((view.refs && view.refs.heads) || []).map((h) => ({ name: h.name, hash: h.hash })),
    selectedBranchKeys: view.branchSelection,
  };
}

function menuBranchEntries(ctx: GgCtx, { repo, multi }: GgMenuRepo): GgMenuCtx {
  const path = multi ? repo.path : null;
  return {
    onSelectBranch: (key: string | undefined) => gitGraphToggleBranchKey(ctx, String(key), true, path),
    onUnselectBranch: (key: string | undefined) => gitGraphToggleBranchKey(ctx, String(key), false, path),
  };
}

function menuRepoSettingEntries(view: GgView): GgMenuCtx {
  return {
    issueLinking: (view.repoConfig && view.repoConfig.issueLinking) || null,
    pullRequestProvider: (view.repoConfig && view.repoConfig.pullRequestProvider) || null,
    defaultBranch: view.headBranchName || 'main',
    defaultRemoteName: gitGraphDefaultRemoteName(view.remotes),
  };
}

function menuPrefEntries(state: GgState): GgMenuCtx {
  return {
    dialogDefaults: (state.globalPrefs && state.globalPrefs.dialogDefaults) || {},
    contextMenuActionsVisibility: (state.globalPrefs && state.globalPrefs.contextMenuActionsVisibility) || {},
  };
}

function menuRefNameEntries(view: GgView): GgMenuCtx {
  return {
    remoteBranchesByLocalName: gitGraphRemoteBranchesByLocalName(view.refs),
    tags: ((view.refs && view.refs.tags) || []).map(gitGraphRefName).filter(Boolean),
  };
}

function menuTableEntries({ project, state, body }: GgCtx, repo: GgRepo): GgMenuCtx {
  return {
    onColumnVisibilityChange: (col: string, visible: boolean) => {
      state.columns[col] = visible;
      void pageDeps.gitGraphPatchGlobalPrefs(state, { columnVisibility: { ...state.columns } });
      pageDeps.gitGraphPaint(project, state, body);
    },
    onCommitsOrderChange: (order: string) => {
      state.order = order;
      void pageDeps.gitGraphPatchRepoConfig(project, state, { commitsOrder: order });
      void pageDeps.gitGraphLoadGraph(project, state, body, { reset: true });
    },
    // The Changes have no view of their own any more (they are this row's
    // panel): the menu's item opens them in a window of their own.
    onOpenSourceControlView: () => gitGraphOpenUncommittedWindow(project, state, body, repo.path),
    ...(splitVcsId(project.id).vcs === 'git' && { onSeeBranchChanges: () => void openBranch(project.id, repo.path) }),
  };
}

/** Compare with the open or ticked commit: only one of this repository. */
function menuCompareBase(state: GgState, tag: string | null): { hash: string; label: string } | null {
  const compareBase = gitGraphCompareBase(state);
  if (!compareBase) return compareBase;
  const split = gitGraphSplitKey(compareBase.hash);
  return (split.tag || null) === (tag || null) ? { ...compareBase, hash: split.sha } : null;
}

function menuStateEntries(state: GgState, { view, tag }: GgMenuRepo): GgMenuCtx {
  const compareBase = menuCompareBase(state, tag);
  const uncommitted = view.uncommitted;
  return {
    hasUntrackedFiles: !!(uncommitted && (uncommitted.changes || []).some((f) => f.status === 'untracked')),
    codeReview: state.codeReview ? { key: state.codeReview.key, reviewedPaths: state.codeReview.reviewedPaths } : null,
    compareBase,
  };
}

function menuCompareEntries({ project, state, body }: GgCtx, { keyOf }: GgMenuRepo): GgMenuCtx {
  return {
    isChecked: (hash: string | undefined) => state.checkedHashes.has(String(keyOf(hash))),
    // Ticking from the menu turns the selection on, so the tick is in sight.
    onSelectForCompare: (hash: string | undefined) => {
      if (!state.selecting) gitGraphSetSelecting(project, state, body, true);
      gitGraphToggleChecked(project, state, body, keyOf(hash));
    },
    onCompare: (hash: string | undefined) => gitGraphCompareWithSelected(project, state, body, keyOf(hash)),
  };
}

function menuFileEntries({ project, state, body }: GgCtx, repo: GgRepo): GgMenuCtx {
  return {
    onMarkFileReviewed: (path: string, reviewed: boolean) => pageDeps.gitGraphSetFileReviewed(project, state, body, { filePath: path, reviewed }),
    onViewDiff: (file: GgMenuFile) => gitGraphOpenFileDiff(project, state, body, { repo, filePath: file.path }),
    onViewFileAtRevision: (file: GgMenuFile) => gitGraphViewFileAtRevision(project, state, body, { repo, file }),
    onViewDiffWithWorkingFile: (file: GgMenuFile) => gitGraphOpenFileDiff(project, state, body, { repo, filePath: file.path, forceWorkingTree: true }),
    // 'openPath' is the reveal-in-file-manager channel and only accepts a
    // directory; opening a file with its OS-default application goes through
    // 'openFileExternally' instead, the same channel every other "open this
    // file externally" call in the app uses.
    onOpenFile: (file: GgMenuFile) => {
      pageDeps.gitGraphMarkFileReviewedIfActive(project, state, body, file.path);
      return gitGraphApi('openFileExternally', file.absolutePath || file.path, repo.path);
    },
  };
}

/** Assembles the full ctx object git-graph-menus.js's gitGraphBuild*Menu functions read (see that file's own header comment for the contract). */
export function gitGraphBuildMenuCtx(tab: GgCtx, repo: GgRepo, target?: GgTargetData | null): GgMenuCtx {
  const { state } = tab;
  const about = menuRepoOf(state, repo);
  const ctx: GgMenuCtx = {
    ...menuRepoEntries(tab, about),
    ...menuRefEntries(about.view),
    ...menuBranchEntries(tab, about),
    ...menuRepoSettingEntries(about.view),
    ...menuPrefEntries(state),
    ...menuRefNameEntries(about.view),
    ...menuTableEntries(tab, repo),
    ...menuStateEntries(state, about),
    ...menuCompareEntries(tab, about),
    ...menuFileEntries(tab, repo),
  };
  gitGraphPopulateTargetField(ctx, state, target, about.view);
  return ctx;
}

/** The repository a right-click is about: the row's for what sits on a row, the open record's for its files and links, the primary's otherwise (the header). */
export function gitGraphTargetRepo(state: GgState, target: GgTargetData): GgRepo | null {
  if (target.kind === 'file' || target.kind === 'link') return gitGraphDetailsRepo(state);
  const onRow = ['commit', 'uncommitted', 'branch', 'remote-branch', 'tag', 'stash'].includes(String(target.kind));
  return onRow && target.hash ? gitGraphRowRepo(state, target.hash) : gitGraphPrimaryRepo(state);
}

/** One call site for every right-click: prefers git-graph-menus.js's real dispatcher, falls back to this file's own when it is not loaded (pre-integration/tests). */
export function gitGraphOpenContextMenu(tab: GgCtx, el: Element, position: unknown): void {
  const target: GgTargetData = { ...pageDeps.gitGraphReadTargetAttrs(el), el };
  if (!target.kind) return;
  const repo = gitGraphTargetRepo(tab.state, target);
  if (!repo) return;
  const ctx = gitGraphBuildMenuCtx(tab, repo, target);
  pageDeps.gitGraphShowContextMenu(el, ctx, position);
}

/** What the double-click handler reads of the tab (git-graph-menus.js's ctx). */
export type GgDoubleClickCtx = { projectId: string; repoPath: string | undefined } & Partial<Record<'localBranchNames', Set<string> | undefined>>;

/** The repository a double-clicked element is of, what reads it again, and its local branches. */
function doubleClickRepo({ project, state, body }: GgCtx, hash: string | null, ctx: GgDoubleClickCtx) {
  // A row of a History of several repositories acts on its own repository,
  // with the plain hash git knows (the key's tag says which it is).
  const rowRepo = gitGraphSplitKey(hash).tag ? gitGraphRowRepo(state, String(hash)) : null;
  if (!rowRepo) return { repoPath: ctx.repoPath, refresh: () => pageDeps.gitGraphLoadGraph(project, state, body, { reset: true }), localBranchNames: ctx.localBranchNames };
  return {
    repoPath: rowRepo.path,
    refresh: () => pageDeps.gitGraphReloadSlice({ project, state, body }, rowRepo.path, { keepScroll: true }),
    localBranchNames: new Set(((gitGraphRowView(state, String(hash)).refs || {}).heads || []).map((h) => h.name)),
  };
}

/**
 * The branch a double-click checks out, or null. Either half of a combined
 * local+remote pill checks out the local branch (the remote half carries
 * data-gg-kind="remote-branch"); a standalone remote pill with no matching
 * local branch has nothing to check out.
 */
function branchToCheckOut(data: GgTargetData, localBranchNames: Set<string> | undefined): string | null {
  if (data.kind === 'branch') return data.refName || null;
  if (data.kind === 'remote-branch' && data.refName && localBranchNames && localBranchNames.has(data.refName)) return data.refName;
  return null;
}

/**
 * Double-click checks out. A commit goes through the same in-app "Checkout
 * Commit…" dialog (and its detached-HEAD warning + session "Always Accept")
 * the commit context menu's Checkout… item uses — never an unconfirmed,
 * fire-and-forget action; a branch is a normal, reversible switch, so it
 * runs immediately the same way the branch menu's Checkout Branch item does.
 */
export function gitGraphHandleDoubleClick(tab: GgCtx, target: Element, ctx: GgDoubleClickCtx): string | null {
  const data = gitGraphReadTargetData(target);
  if (!data) return null;
  const { project, state, body } = tab;
  const { repoPath, refresh, localBranchNames } = doubleClickRepo(tab, data.hash, ctx);
  if (data.kind === 'commit' && data.hash) {
    const row = state.rows.find((r) => r.hash === data.hash);
    void pageDeps.gitGraphShowCheckoutCommitDialog({ projectId: ctx.projectId, folderPath: repoPath, refresh, commitHash: gitGraphPlainHash(data.hash), commitShortHash: row && row.shortHash });
    return 'checkoutCommit';
  }
  const name = branchToCheckOut(data, localBranchNames);
  if (name === null) return null;
  const onActionError = (message: string): void => {
    state.error = message;
    pageDeps.gitGraphPaint(project, state, body);
  };
  void pageDeps.gitGraphRunImmediateAction({ projectId: ctx.projectId, folderPath: repoPath, refresh, onActionError }, 'checkoutBranchImmediate', { name });
  return 'checkoutBranchImmediate';
}
