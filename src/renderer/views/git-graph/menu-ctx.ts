// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph tab's context menus: the dispatch to git-graph-menus.js, the
// branch and tag selections, the ctx object the menu builders read, the
// repository a right-click is about, and double-click. Ported 1:1 from
// project-git-graph-view.js (the menu builders themselves stay legacy and are
// found by name when called).
import type { GgBody, GgProject, GgRepo, GgState } from './types';
import type { GgTargetData } from './helpers';
import { gitGraphReadTargetData } from './helpers';
import { gitGraphPlainHash, gitGraphRepoKey, gitGraphSplitKey } from './render';
import type { GgView } from './state';
import {
  gitGraphApi, gitGraphDetailsRepo, gitGraphIsMulti, gitGraphPrimaryRepo, gitGraphRepoTag, gitGraphRowRepo,
  gitGraphRowView, gitGraphSaveUiPrefs, gitGraphViewByPath,
} from './state';
import { pageDeps } from './page-deps';
import { gitGraphLoadGraph, gitGraphReloadSlice } from './data';
import { gitGraphPaint } from './paint';
import { gitGraphCompareBase, gitGraphCompareWithSelected, gitGraphSetSelecting, gitGraphToggleChecked } from './table';
import { gitGraphOpenFileDiff, gitGraphOpenUncommittedWindow, gitGraphViewFileAtRevision } from './details';

/** The ctx object git-graph-menus.js's gitGraphBuild*Menu functions read (see that file's own header comment for the contract). */
export type GgMenuCtx = Record<string, unknown>;

/** What a menu item's file carries (the open record's file). */
interface GgMenuFile { path: string; absolutePath?: string; [key: string]: unknown }

/** kind -> which of git-graph-menus.js's real gitGraphBuild*Menu functions to call. */
export const GG_MENU_BUILDERS: Record<string, string> = {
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
  const builderName = data.kind === 'branch' && data.refType === 'remote' ? GG_MENU_BUILDERS['remote-branch'] : GG_MENU_BUILDERS[data.kind as string];
  const builder = builderName ? (pageDeps as unknown as Record<string, ((ctx: GgMenuCtx) => unknown) | undefined>)[builderName] : null;
  if (typeof builder !== 'function') return false; // a kind with no menu
  pageDeps.showContextMenu(builder(ctx) as never, position as never);
  return true;
}

/** Every branch the dropdown lists for a repository: `state` is the state, or a slice. */
export function gitGraphAllBranchKeys(state: GgView): string[] {
  const heads = ((state.refs && state.refs.heads) || []).map(h => h.name);
  const visibleRemotes = pageDeps.gitGraphVisibleRemotes((state.refs && state.refs.remotes) || [], state.repoConfig && state.repoConfig.perRemoteVisibility);
  const remotes = visibleRemotes.map(r => `${r.remote}/${r.name}`);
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
export function gitGraphToggleBranchKey(project: GgProject, state: GgState, body: GgBody, key: string, select: boolean, path?: string | null): void {
  const slice = path && gitGraphIsMulti(state) ? state.slices.get(path) : null;
  const view = slice || state;
  const current = view.branchSelection === 'all' ? new Set(gitGraphAllBranchKeys(view)) : new Set(view.branchSelection);
  if (select) current.add(key); else current.delete(key);
  if (slice) {
    void gitGraphCommitSelections(project, state, body, 'branches', [{ path: path as string, next: [...current] }]);
    return;
  }
  state.branchSelection = [...current];
  gitGraphSaveUiPrefs(project.id, state);
  void pageDeps.gitGraphPatchRepoConfig(project, state, { branchDropdownSelection: state.branchSelection });
  void gitGraphLoadGraph(project, state, body, { reset: true });
}

/**
 * New branch or tag selections for repositories of a History of several: each
 * lands on its slice (and on the state's own fields for the primary), is
 * remembered, and the repositories that changed are read again.
 * tab: 'branches' | 'tags'; changes: [{ path, next }].
 */
export function gitGraphCommitSelections(project: GgProject, state: GgState, body: GgBody, tab: 'branches' | 'tags', changes: { path: string; next: string | string[] }[]): Promise<void> {
  const field = tab === 'tags' ? 'tagSelection' : 'branchSelection';
  for (const { path, next } of changes) {
    const slice = state.slices.get(path);
    if (slice) slice[field] = next;
    if (path === state.selectedRepo) state[field] = next;
    if (field === 'branchSelection') void pageDeps.gitGraphPatchRepoConfigFor(project, state, path, { branchDropdownSelection: next });
  }
  gitGraphSaveUiPrefs(project.id, state);
  if (changes.length === 1) return gitGraphReloadSlice(project, state, body, changes[0].path, {});
  return gitGraphLoadGraph(project, state, body, { reset: true });
}

export function gitGraphDefaultRemoteName(remotes: { name: string }[] | null | undefined): string | null {
  if (!remotes || !remotes.length) return null;
  return (remotes.find(r => r.name === 'origin') || remotes[0]).name;
}

export function gitGraphRemoteBranchesByLocalName(refs: { remotes?: { name: string }[] } | null | undefined): Record<string, { name: string }[]> {
  const map: Record<string, { name: string }[]> = {};
  for (const remote of (refs && refs.remotes) || []) {
    if (!map[remote.name]) map[remote.name] = [];
    map[remote.name].push(remote);
  }
  return map;
}

/** The open record, as far as the file menu reads it. */
interface GgDetailsForFile {
  files?: { path: string; status?: string }[];
  mode?: string;
  kind?: string;
  toHash?: string;
  hash?: string;
  commit?: { shortHash?: string } | null;
}

/** Builds the file-menu target object git-graph-menus.js's gitGraphBuildFileMenu expects. */
export function gitGraphBuildFileCtx(state: GgState, filePath: string): GgMenuCtx {
  const data = (state.detailsData || {}) as GgDetailsForFile;
  const file = (data.files || []).find(f => f.path === filePath) || { path: filePath, status: 'modified' };
  const repo = gitGraphDetailsRepo(state);
  const isUncommittedSide = (data.mode === 'single' && data.kind === 'uncommitted') || (data.mode === 'compare' && gitGraphPlainHash(data.toHash as string) === '#uncommitted');
  const isSingleHistorical = data.mode === 'single' && data.kind !== 'uncommitted';
  return {
    path: file.path,
    relativePath: file.path,
    absolutePath: repo ? `${repo.path}/${file.path}` : file.path,
    status: file.status,
    existsOnDisk: file.status !== 'deleted',
    isWorkingTreeSide: isUncommittedSide,
    isHistoricalSingleCommit: isSingleHistorical,
    revisionHash: isSingleHistorical ? gitGraphPlainHash(data.hash as string) : null,
    revisionShortHash: isSingleHistorical ? (data.commit && data.commit.shortHash) : null,
  };
}

/**
 * Fills in the one target-specific field (commit/localBranch/remoteBranch/tag/stash/file/columnHeader/link) git-graph-menus.js's ctx contract expects, from the frozen data-gg-* attributes.
 * The menus and git speak plain hashes: with several repositories shown the
 * rows' keys are turned back into them, and `view` is the repository's data
 * (its slice) the refs and stashes are read from.
 */
export function gitGraphPopulateTargetField(ctx: GgMenuCtx, state: GgState, target: GgTargetData | null | undefined, view: GgView = state): void {
  if (!target) return;
  const plain = gitGraphPlainHash as (key: string) => string;
  if (target.kind === 'commit' || target.kind === 'uncommitted') {
    const row = state.rows.find(r => r.hash === target.hash);
    if (row) {
      const children = ((state.childrenByHash && state.childrenByHash.get(row.hash)) || []).map(c => ({ hash: plain(c.hash), parents: (c.parents || []).map(plain) }));
      ctx.commit = { hash: plain(row.hash), shortHash: row.shortHash, subject: row.subject, parents: (row.parents || []).map(plain), children };
    }
  } else if (target.kind === 'branch' && target.refType !== 'remote') {
    ctx.localBranch = { name: target.refName, hash: plain(target.hash as string) };
  } else if (target.kind === 'remote-branch' || (target.kind === 'branch' && target.refType === 'remote')) {
    ctx.remoteBranch = { remote: target.remote, name: target.refName, hash: plain(target.hash as string) };
  } else if (target.kind === 'tag') {
    const known = ((view.refs && (view.refs.tags as { name?: string; annotated?: boolean }[])) || []).find(t => t.name === target.refName);
    ctx.tag = { name: target.refName, hash: plain(target.hash as string), annotated: !!(known && known.annotated) };
  } else if (target.kind === 'stash') {
    const stash = ((view.stashes || []) as { hash: string; index?: number; branch?: string; message?: string }[]).find(s => s.hash === plain(target.hash as string));
    ctx.stash = stash ? { hash: stash.hash, index: stash.index, branch: stash.branch, message: stash.message } : { hash: plain(target.hash as string) };
  } else if (target.kind === 'file') {
    ctx.file = gitGraphBuildFileCtx(state, target.filePath as string);
  } else if (target.kind === 'column-header') {
    ctx.columnHeader = { columnVisibility: state.columns, commitsOrder: state.order };
  } else if (target.kind === 'link') {
    ctx.link = { url: (target.el && (target.el.getAttribute('href') || (target.el as HTMLAnchorElement).href)) || '' };
  }
}

/** Assembles the full ctx object git-graph-menus.js's gitGraphBuild*Menu functions read (see that file's own header comment for the contract). */
export function gitGraphBuildMenuCtx(project: GgProject, state: GgState, body: GgBody, repo: GgRepo, target?: GgTargetData | null): GgMenuCtx {
  // With several repositories shown, everything about the repository (refs,
  // remotes, config, HEAD) is its slice's, and the menus get plain hashes.
  const view = gitGraphViewByPath(state, repo.path);
  const multi = view !== state;
  const tag = multi ? gitGraphRepoTag(state, repo.path) : null;
  const keyOf = (hash: string): string => (tag ? gitGraphRepoKey(tag, hash) : hash);
  // Compare with the open or ticked commit: only one of this repository.
  let compareBase = gitGraphCompareBase(state) as { hash: string; [key: string]: unknown } | null;
  if (compareBase) {
    const split = gitGraphSplitKey(compareBase.hash);
    compareBase = (split.tag || null) === (tag || null) ? { ...compareBase, hash: split.sha as string } : null;
  }
  const codeReview = state.codeReview as { key: unknown; reviewedPaths: unknown } | null;
  const uncommitted = view.uncommitted as { changes?: { status?: string }[] } | null | undefined;
  const ctx: GgMenuCtx = {
    projectId: project.id,
    folderPath: repo.path,
    refresh: multi
      ? () => gitGraphReloadSlice(project, state, body, repo.path, { keepScroll: true })
      : () => gitGraphLoadGraph(project, state, body, { reset: true }),
    onActionError: (message: string) => { state.error = message; gitGraphPaint(project, state, body); },
    head: { hash: view.headHash || null, branch: view.headBranchName || null },
    remotes: view.remotes || [],
    localBranches: ((view.refs && view.refs.heads) || []).map(h => ({ name: h.name, hash: h.hash })),
    selectedBranchKeys: view.branchSelection,
    onSelectBranch: (key: string) => gitGraphToggleBranchKey(project, state, body, key, true, multi ? repo.path : null),
    onUnselectBranch: (key: string) => gitGraphToggleBranchKey(project, state, body, key, false, multi ? repo.path : null),
    issueLinking: (view.repoConfig && view.repoConfig.issueLinking) || null,
    pullRequestProvider: (view.repoConfig && view.repoConfig.pullRequestProvider) || null,
    defaultBranch: view.headBranchName || 'main',
    defaultRemoteName: gitGraphDefaultRemoteName(view.remotes as { name: string }[]),
    dialogDefaults: (state.globalPrefs && state.globalPrefs.dialogDefaults) || {},
    contextMenuActionsVisibility: (state.globalPrefs && state.globalPrefs.contextMenuActionsVisibility) || {},
    remoteBranchesByLocalName: gitGraphRemoteBranchesByLocalName(view.refs),
    tags: ((view.refs && (view.refs.tags as unknown[])) || []).map(t => (typeof t === 'string' ? t : t && (t as { name?: string }).name)).filter(Boolean),
    onColumnVisibilityChange: (col: string, visible: boolean) => {
      state.columns[col] = visible;
      void pageDeps.gitGraphPatchGlobalPrefs(state, { columnVisibility: { ...state.columns } });
      gitGraphPaint(project, state, body);
    },
    onCommitsOrderChange: (order: string) => {
      state.order = order;
      void pageDeps.gitGraphPatchRepoConfig(project, state, { commitsOrder: order });
      void gitGraphLoadGraph(project, state, body, { reset: true });
    },
    // The Changes have no view of their own any more (they are this row's
    // panel): the menu's item opens them in a window of their own.
    onOpenSourceControlView: () => gitGraphOpenUncommittedWindow(project, state, body, repo.path),
    hasUntrackedFiles: !!(uncommitted && (uncommitted.changes || []).some(f => f.status === 'untracked')),
    codeReview: state.codeReview ? { key: codeReview?.key, reviewedPaths: codeReview?.reviewedPaths } : null,
    compareBase,
    isChecked: (hash: string) => state.checkedHashes.has(keyOf(hash)),
    // Ticking from the menu turns the selection on, so the tick is in sight.
    onSelectForCompare: (hash: string) => {
      if (!state.selecting) gitGraphSetSelecting(project, state, body, true);
      gitGraphToggleChecked(project, state, body, keyOf(hash));
    },
    onCompare: (hash: string) => gitGraphCompareWithSelected(project, state, body, keyOf(hash)),
    onMarkFileReviewed: (path: string, reviewed: boolean) => pageDeps.gitGraphSetFileReviewed(project, state, body, path, reviewed),
    onViewDiff: (file: GgMenuFile) => gitGraphOpenFileDiff(project, state, body, repo, file.path),
    onViewFileAtRevision: (file: GgMenuFile) => gitGraphViewFileAtRevision(project, state, body, repo, file),
    onViewDiffWithWorkingFile: (file: GgMenuFile) => gitGraphOpenFileDiff(project, state, body, repo, file.path, { forceWorkingTree: true }),
    // 'openPath' is the reveal-in-file-manager channel and only accepts a
    // directory; opening a file with its OS-default application goes through
    // 'openFileExternally' instead, the same channel every other "open this
    // file externally" call in the app uses.
    onOpenFile: (file: GgMenuFile) => { pageDeps.gitGraphMarkFileReviewedIfActive(project, state, body, file.path); return gitGraphApi('openFileExternally', file.absolutePath || file.path, repo.path); },
  };
  gitGraphPopulateTargetField(ctx, state, target, view);
  return ctx;
}

/** The repository a right-click is about: the row's for what sits on a row, the open record's for its files and links, the primary's otherwise (the header). */
export function gitGraphTargetRepo(state: GgState, target: GgTargetData): GgRepo | null {
  if (target.kind === 'file' || target.kind === 'link') return gitGraphDetailsRepo(state);
  const onRow = ['commit', 'uncommitted', 'branch', 'remote-branch', 'tag', 'stash'].includes(target.kind as string);
  return onRow && target.hash ? gitGraphRowRepo(state, target.hash) : gitGraphPrimaryRepo(state);
}

/** One call site for every right-click: prefers git-graph-menus.js's real dispatcher, falls back to this file's own when it is not loaded (pre-integration/tests). */
export function gitGraphOpenContextMenu(project: GgProject, state: GgState, body: GgBody, el: Element, position: unknown): void {
  const target = { ...pageDeps.gitGraphReadTargetAttrs(el), el } as unknown as GgTargetData | null;
  if (!target || !target.kind) return;
  const repo = gitGraphTargetRepo(state, target);
  if (!repo) return;
  const ctx = gitGraphBuildMenuCtx(project, state, body, repo, target);
  pageDeps.gitGraphShowContextMenu(el, ctx, position);
}

/** What the double-click handler reads of the tab (git-graph-menus.js's ctx). */
export interface GgDoubleClickCtx {
  projectId: string;
  repoPath: string;
  localBranchNames?: Set<string>;
}

/**
 * Double-click checks out. A commit goes through the same in-app "Checkout
 * Commit…" dialog (and its detached-HEAD warning + session "Always Accept")
 * the commit context menu's Checkout… item uses — never an unconfirmed,
 * fire-and-forget action; a branch is a normal, reversible switch, so it
 * runs immediately the same way the branch menu's Checkout Branch item does.
 */
export function gitGraphHandleDoubleClick(project: GgProject, state: GgState, body: GgBody, target: Element, ctx: GgDoubleClickCtx): string | null {
  const data = gitGraphReadTargetData(target);
  if (!data) return null;
  // A row of a History of several repositories acts on its own repository,
  // with the plain hash git knows (the key's tag says which it is).
  const multiRow = !!gitGraphSplitKey(data.hash as string).tag;
  const rowRepo = multiRow ? gitGraphRowRepo(state, data.hash as string) : null;
  const repoPath = rowRepo ? rowRepo.path : ctx.repoPath;
  const refresh = rowRepo
    ? () => gitGraphReloadSlice(project, state, body, repoPath, { keepScroll: true })
    : () => gitGraphLoadGraph(project, state, body, { reset: true });
  const onActionError = (message: string): void => { state.error = message; gitGraphPaint(project, state, body); };
  const plainHash = gitGraphPlainHash(data.hash as string);
  const localBranchNames = rowRepo
    ? new Set((((gitGraphRowView(state, data.hash as string).refs) || {}).heads || []).map(h => h.name))
    : ctx.localBranchNames;
  if (data.kind === 'commit' && data.hash) {
    const row = state.rows.find(r => r.hash === data.hash);
    void pageDeps.gitGraphShowCheckoutCommitDialog({ projectId: ctx.projectId, folderPath: repoPath, refresh, commitHash: plainHash, commitShortHash: row && row.shortHash });
    return 'checkoutCommit';
  }
  if (data.kind === 'branch' && data.refName) {
    void pageDeps.gitGraphRunImmediateAction({ projectId: ctx.projectId, folderPath: repoPath, refresh, onActionError }, 'checkoutBranchImmediate', { name: data.refName });
    return 'checkoutBranchImmediate';
  }
  // Either half of a combined local+remote pill checks out the local branch
  // (the remote half carries data-gg-kind="remote-branch"); a standalone
  // remote pill with no matching local branch has nothing to check out.
  if (data.kind === 'remote-branch' && data.refName && localBranchNames && localBranchNames.has(data.refName)) {
    void pageDeps.gitGraphRunImmediateAction({ projectId: ctx.projectId, folderPath: repoPath, refresh, onActionError }, 'checkoutBranchImmediate', { name: data.refName });
    return 'checkoutBranchImmediate';
  }
  return null;
}
