// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Context menu builders for the Git Graph tab.
//
// Every gitGraphBuild*Menu(ctx) function is pure: it reads only the fields on
// `ctx` (built by the caller from the frozen data-gg-* attributes,
// plus the view-state object project-git-graph-view.js passes in) and returns
// a `showContextMenu`-shaped item array (ui/menu-model.ts's item shape — no new
// menu infrastructure). Nothing here re-derives ancestry
// or ref data the view already has, and nothing here talks to window.api
// except from inside an item's own onClick.
//
// ctx contract (fields used depend on which menu; unused fields are ignored),
// see MenuCtx below. The dialogs (gitGraphShow*Dialog), knGitMenuItems and
// showContextMenu are the page's, looked up when an item is built or clicked.
import type { GitGraphActionAnswer as ActionResult } from '../../../../common/ipc/types';
import { present } from '../../../../common/present';
import { pageDeps } from '../page-deps';
import { pageApi } from '../shared/page-api';
import { isMenuIcon } from './menu-values';
import { gitGraphBuildIssueUrl, gitGraphBuildPullRequestUrl, gitGraphParseRemoteUrl, gitGraphResolvePullRequestUrl, gitGraphSuggestNextTagName } from './menu-suggestions';
import { gitGraphOpenExternal, gitGraphRunImmediateAction } from './menu-outside';
import { gitGraphIsBranchSelected, gitGraphIsHeadCommit, gitGraphIsCurrentBranchTip, gitGraphCommitDropVisible, gitGraphClosestAttr, gitGraphReadTargetAttrs } from './menu-rules';
import type { GgMenuItem, GgCommit, GgFile, GgTag, MenuCtx } from './menu-types';

export { gitGraphIsBranchSelected, gitGraphIsHeadCommit, gitGraphIsCurrentBranchTip, gitGraphCommitDropVisible, gitGraphClosestAttr, gitGraphReadTargetAttrs };
export { gitGraphOpenExternal, gitGraphRunImmediateAction };
export { gitGraphBuildIssueUrl, gitGraphBuildPullRequestUrl, gitGraphParseRemoteUrl, gitGraphResolvePullRequestUrl, gitGraphSuggestNextTagName };
export type { GgFile, GgMenuItem, MenuCtx } from './menu-types';

type Api = ReturnType<typeof pageApi>;
type DialogName = Extract<keyof typeof pageDeps, `gitGraphShow${string}Dialog`>;

// --- Small shared helpers ---

/** One of the dialogs (dialogs.ts), by name, through page-deps.ts. */
function dialog(name: DialogName, params: Record<string, unknown>): unknown {
  return pageDeps[name](params);
}

/** The fields every dialog takes, then its own. */
const dialogParams = (ctx: MenuCtx, extra: Record<string, unknown>): Record<string, unknown> => ({
  projectId: ctx.projectId,
  folderPath: ctx.folderPath,
  refresh: ctx.refresh,
  ...extra,
});

/** The dialog's defaults a user set (GlobalPrefs.dialogDefaults). */
const defaultsOf = (ctx: MenuCtx, key: string): unknown => ctx.dialogDefaults && ctx.dialogDefaults[key];

export function gitGraphCopyText(text: unknown): void {
  const api = pageApi();
  const sent: unknown = text ?? '';
  if (api && api.writeClipboard) api.writeClipboard(String(sent));
}

/**
 * "Create Archive" never sends a destination path itself — main.js shows the
 * real native Save dialog and only ever hands createArchive the path *that*
 * returned, so a script running in this renderer can never point the write
 * at an arbitrary file. `suggestedName` is only a filename hint for the
 * dialog, not a path.
 */
export async function gitGraphRunCreateArchive(ctx: MenuCtx, { ref, refType, remote, suggestedName }: Partial<Record<'ref' | 'remote' | 'suggestedName', string | undefined>> & { refType?: string }): Promise<ActionResult | null> {
  const api: Api = pageApi();
  if (!(api && api.saveGitGraphArchive)) return null;
  const result = await api.saveGitGraphArchive(ctx.projectId, ctx.folderPath, { ref, refType, remote, suggestedName });
  if (!result || result.cancelled) return result || null;
  if (result.error) {
    if (typeof ctx.onActionError === 'function') ctx.onActionError(result.error);
    return null;
  }
  return result;
}

// --- Commit row ---

/** The knowledge links' items of a menu (knowledge/links.tsx). */
function knowledgeItems(ctx: MenuCtx, kind: string, commit?: GgCommit): GgMenuItem[] {
  return commit === undefined ? pageDeps.knGitMenuItems(ctx, kind) : pageDeps.knGitMenuItems(ctx, kind, commit);
}

/** Compare, at the top of the menu of a commit and of Uncommitted Changes:
 * Compare with the commit open (or the only one ticked), and the tick of the
 * History's first column. */
export function gitGraphCompareMenuItems(ctx: MenuCtx, hash: string | undefined): GgMenuItem[] {
  const base = ctx.compareBase && ctx.compareBase.hash !== hash ? ctx.compareBase : null;
  const checked = !!(ctx.isChecked && ctx.isChecked(hash));
  const items: GgMenuItem[] = [];
  if (base) items.push({ id: 'compareWithSelected', label: `Compare with ${base.label}`, onClick: () => ctx.onCompare && ctx.onCompare(hash) });
  items.push({ id: 'selectForCompare', label: checked ? 'Unselect for Compare' : 'Select for Compare', onClick: () => ctx.onSelectForCompare && ctx.onSelectForCompare(hash) });
  items.push({ sep: true });
  return items;
}

export function gitGraphBuildCommitMenu(ctx: MenuCtx): GgMenuItem[] {
  const commit: GgCommit = ctx.commit || {};
  const isHead = gitGraphIsHeadCommit(ctx);
  const isCurrentBranchTip = gitGraphIsCurrentBranchTip(ctx);
  const dropVisible = gitGraphCommitDropVisible(commit);
  const items = gitGraphCompareMenuItems(ctx, commit.hash);
  items.push(
    { id: 'addTag', label: 'Add Tag…', icon: gitGraphMenuIcon('tag'), onClick: () => dialog('gitGraphShowAddTagDialog', dialogParams(ctx, { commitHash: commit.hash, commitShortHash: commit.shortHash, remotes: ctx.remotes, suggestedName: gitGraphSuggestNextTagName(ctx.tags), defaults: defaultsOf(ctx, 'addTag') })) },
    { id: 'createBranch', label: 'Create Branch…', icon: gitGraphMenuIcon('branch'), onClick: () => dialog('gitGraphShowCreateBranchDialog', dialogParams(ctx, { commitHash: commit.hash, defaults: defaultsOf(ctx, 'createBranch') })) },
    { sep: true },
  );
  if (!isHead) items.push({ id: 'checkout', label: 'Checkout…', onClick: () => dialog('gitGraphShowCheckoutCommitDialog', dialogParams(ctx, { commitHash: commit.hash, commitShortHash: commit.shortHash })) });
  items.push(
    { id: 'cherrypick', label: 'Cherry Pick…', icon: gitGraphMenuIcon('cherryPick'), onClick: () => dialog('gitGraphShowCherryPickDialog', dialogParams(ctx, { commitHash: commit.hash, commitShortHash: commit.shortHash, parents: commit.parents, defaults: defaultsOf(ctx, 'cherryPick') })) },
    { id: 'revert', label: 'Revert…', icon: gitGraphMenuIcon('revert'), onClick: () => dialog('gitGraphShowRevertDialog', dialogParams(ctx, { commitHash: commit.hash, commitShortHash: commit.shortHash, parents: commit.parents })) },
  );
  if (dropVisible) items.push({ id: 'drop', label: 'Drop…', danger: true, onClick: () => dialog('gitGraphShowDropCommitDialog', dialogParams(ctx, { commitHash: commit.hash, commitShortHash: commit.shortHash })) });
  items.push({ sep: true });
  if (!isCurrentBranchTip) {
    items.push(
      { id: 'merge', label: 'Merge into current branch…', icon: gitGraphMenuIcon('merge'), onClick: () => dialog('gitGraphShowMergeDialog', dialogParams(ctx, { currentBranch: ctx.head && ctx.head.branch, ref: commit.hash, refType: 'hash', refLabel: commit.shortHash, defaults: defaultsOf(ctx, 'merge') })) },
      {
        id: 'rebase',
        label: 'Rebase current branch on this Commit…',
        icon: gitGraphMenuIcon('rebase'),
        onClick: () => dialog('gitGraphShowRebaseDialog', dialogParams(ctx, { currentBranch: ctx.head && ctx.head.branch, upstream: commit.hash, upstreamRefType: 'hash', upstreamLabel: commit.shortHash, defaults: defaultsOf(ctx, 'rebase') })),
      },
    );
  }
  items.push(
    {
      id: 'resetCurrentBranchToCommit',
      label: 'Reset current branch to this Commit…',
      icon: gitGraphMenuIcon('reset'),
      onClick: () => dialog('gitGraphShowResetToCommitDialog', dialogParams(ctx, { currentBranch: ctx.head && ctx.head.branch, commitHash: commit.hash, commitShortHash: commit.shortHash, defaults: defaultsOf(ctx, 'resetCurrentBranchToCommit') })),
    },
    { sep: true },
    ...knowledgeItems(ctx, 'commit', commit),
    { id: 'copyHash', label: 'Copy Commit Hash to Clipboard', onClick: () => gitGraphCopyText(commit.hash) },
    { id: 'copySubject', label: 'Copy Commit Subject to Clipboard', onClick: () => gitGraphCopyText(commit.subject) },
  );
  if (ctx.branchName) items.push({ id: 'copyBranchName', label: 'Copy Branch Name to Clipboard', onClick: () => gitGraphCopyText(ctx.branchName) });
  return gitGraphApplyMenuVisibility(items, ctx, 'commit');
}

// --- Uncommitted Changes row ---

export function gitGraphBuildUncommittedMenu(ctx: MenuCtx): GgMenuItem[] {
  const items: GgMenuItem[] = [
    ...gitGraphCompareMenuItems(ctx, '#uncommitted'),
    { id: 'stash', label: 'Stash uncommitted changes…', icon: gitGraphMenuIcon('stash'), onClick: () => dialog('gitGraphShowStashPushDialog', dialogParams(ctx, { defaults: defaultsOf(ctx, 'stashUncommittedChanges') })) },
    { id: 'reset', label: 'Reset uncommitted changes…', danger: true, onClick: () => dialog('gitGraphShowResetUncommittedDialog', dialogParams(ctx, { defaults: defaultsOf(ctx, 'resetUncommittedChanges') })) },
  ];
  if (ctx.hasUntrackedFiles) items.push({ id: 'clean', label: 'Clean untracked files…', danger: true, onClick: () => dialog('gitGraphShowCleanUntrackedDialog', dialogParams(ctx, { defaults: defaultsOf(ctx, 'cleanUntracked') })) });
  items.push({ sep: true }, ...knowledgeItems(ctx, 'uncommitted'), { id: 'openSourceControlView', label: 'Open in a Window', icon: gitGraphMenuIcon('popOut'), onClick: () => ctx.onOpenSourceControlView && ctx.onOpenSourceControlView() });
  return gitGraphApplyMenuVisibility(items, ctx, 'uncommittedChanges');
}

// --- Local branch label ---

/** The changes of a branch are read from the files on disk: only the one that is checked out has them. */
const seeChangesItems = (ctx: MenuCtx, isCurrent: boolean): GgMenuItem[] => (isCurrent && ctx.onSeeBranchChanges ? [{ id: 'seeBranchChanges', label: 'See Branch Changes', icon: gitGraphMenuIcon('popOut'), onClick: ctx.onSeeBranchChanges }] : []);

export function gitGraphBuildLocalBranchMenu(ctx: MenuCtx): GgMenuItem[] {
  const branch: Partial<NonNullable<MenuCtx['localBranch']>> = ctx.localBranch || {};
  const isCurrent = !!(ctx.head && ctx.head.branch === branch.name);
  const key = branch.name;
  const selected = gitGraphIsBranchSelected(ctx.selectedBranchKeys, key);
  const items = seeChangesItems(ctx, isCurrent);
  if (!isCurrent) items.push({ id: 'checkout', label: 'Checkout Branch', onClick: () => gitGraphRunImmediateAction(ctx, 'checkoutBranchImmediate', { name: branch.name }) });
  items.push({ id: 'rename', label: 'Rename Branch…', onClick: () => dialog('gitGraphShowRenameBranchDialog', dialogParams(ctx, { oldName: branch.name })) });
  if (!isCurrent)
    items.push({
      id: 'delete',
      label: 'Delete Branch…',
      danger: true,
      onClick: () => dialog('gitGraphShowDeleteBranchDialog', dialogParams(ctx, { name: branch.name, remoteMatches: ((ctx.remoteBranchesByLocalName && ctx.remoteBranchesByLocalName[String(branch.name)]) || []).map((r) => ({ name: r.remote })), defaults: defaultsOf(ctx, 'deleteBranch') })),
    });
  items.push({ sep: true });
  if (!isCurrent) {
    items.push(
      { id: 'merge', label: 'Merge into current branch…', icon: gitGraphMenuIcon('merge'), onClick: () => dialog('gitGraphShowMergeDialog', dialogParams(ctx, { currentBranch: ctx.head && ctx.head.branch, ref: branch.name, refType: 'branch', refLabel: branch.name, defaults: defaultsOf(ctx, 'merge') })) },
      {
        id: 'rebase',
        label: 'Rebase current branch on Branch…',
        icon: gitGraphMenuIcon('rebase'),
        onClick: () => dialog('gitGraphShowRebaseDialog', dialogParams(ctx, { currentBranch: ctx.head && ctx.head.branch, upstream: branch.name, upstreamRefType: 'branch', upstreamLabel: branch.name, defaults: defaultsOf(ctx, 'rebase') })),
      },
    );
  }
  items.push({ id: 'push', label: 'Push Branch…', icon: gitGraphMenuIcon('push'), onClick: () => dialog('gitGraphShowPushBranchDialog', dialogParams(ctx, { name: branch.name, remotes: ctx.remotes, defaultRemote: ctx.defaultRemoteName, defaults: defaultsOf(ctx, 'pushBranch') })) });

  const issueUrl = gitGraphBuildIssueUrl(ctx.issueLinking, branch.name);
  const prUrl = gitGraphResolvePullRequestUrl(ctx, branch.name);
  items.push({ sep: true }); // Create Archive + Select/Unselect are always shown
  if (issueUrl) items.push({ id: 'viewIssue', label: 'View Issue', onClick: () => gitGraphOpenExternal(issueUrl) });
  if (prUrl) items.push({ id: 'createPullRequest', label: 'Create Pull Request…', onClick: () => gitGraphOpenExternal(prUrl) });
  items.push({ id: 'createArchive', label: 'Create Archive', icon: gitGraphMenuIcon('archive'), onClick: () => gitGraphRunCreateArchive(ctx, { ref: branch.name, refType: 'branch', suggestedName: branch.name }) });
  if (!selected) items.push({ id: 'select', label: 'Select in Branches Dropdown', onClick: () => ctx.onSelectBranch && ctx.onSelectBranch(key) });
  else items.push({ id: 'unselect', label: 'Unselect in Branches Dropdown', onClick: () => ctx.onUnselectBranch && ctx.onUnselectBranch(key) });
  items.push({ sep: true }, { id: 'copyName', label: 'Copy Branch Name to Clipboard', onClick: () => gitGraphCopyText(branch.name) });
  return gitGraphApplyMenuVisibility(items, ctx, 'branch');
}

// --- Remote branch label ---

export function gitGraphBuildRemoteBranchMenu(ctx: MenuCtx): GgMenuItem[] {
  const rb: Partial<NonNullable<MenuCtx['remoteBranch']>> = ctx.remoteBranch || {};
  const key = `${rb.remote}/${rb.name}`;
  const selected = gitGraphIsBranchSelected(ctx.selectedBranchKeys, key);
  const localMatch = (ctx.localBranches || []).find((b) => b.name === rb.name);
  const fetchVisible = !!localMatch && !(ctx.head && ctx.head.branch === localMatch.name);
  const items: GgMenuItem[] = [
    { id: 'checkout', label: 'Checkout Branch…', onClick: () => dialog('gitGraphShowCheckoutRemoteBranchDialog', dialogParams(ctx, { remote: rb.remote, shortName: rb.name })) },
    { id: 'delete', label: 'Delete Remote Branch…', danger: true, onClick: () => dialog('gitGraphShowDeleteRemoteBranchDialog', dialogParams(ctx, { remote: rb.remote, shortName: rb.name })) },
  ];
  if (fetchVisible) items.push({ id: 'fetchIntoLocalBranch', label: 'Fetch into local branch…', onClick: () => dialog('gitGraphShowFetchIntoLocalBranchDialog', dialogParams(ctx, { remote: rb.remote, shortName: rb.name, localName: rb.name, defaults: defaultsOf(ctx, 'fetchIntoLocalBranch') })) });
  items.push(
    { sep: true },
    { id: 'merge', label: 'Merge into current branch…', icon: gitGraphMenuIcon('merge'), onClick: () => dialog('gitGraphShowMergeDialog', dialogParams(ctx, { currentBranch: ctx.head && ctx.head.branch, ref: rb.name, refType: 'remote-branch', remote: rb.remote, refLabel: key, defaults: defaultsOf(ctx, 'merge') })) },
    { id: 'pull', label: 'Pull into current branch…', onClick: () => dialog('gitGraphShowPullBranchDialog', dialogParams(ctx, { remote: rb.remote, shortName: rb.name, currentBranch: ctx.head && ctx.head.branch, defaults: defaultsOf(ctx, 'pullBranch') })) },
  );

  const issueUrl = gitGraphBuildIssueUrl(ctx.issueLinking, rb.name);
  const prUrl = gitGraphResolvePullRequestUrl(ctx, rb.name, rb.remote);
  items.push({ sep: true });
  if (issueUrl) items.push({ id: 'viewIssue', label: 'View Issue', onClick: () => gitGraphOpenExternal(issueUrl) });
  if (prUrl) items.push({ id: 'createPullRequest', label: 'Create Pull Request', onClick: () => gitGraphOpenExternal(prUrl) });
  items.push({ id: 'createArchive', label: 'Create Archive', icon: gitGraphMenuIcon('archive'), onClick: () => gitGraphRunCreateArchive(ctx, { ref: rb.name, refType: 'remote-branch', remote: rb.remote, suggestedName: `${rb.remote}-${rb.name}` }) });
  if (!selected) items.push({ id: 'select', label: 'Select in Branches Dropdown', onClick: () => ctx.onSelectBranch && ctx.onSelectBranch(key) });
  else items.push({ id: 'unselect', label: 'Unselect in Branches Dropdown', onClick: () => ctx.onUnselectBranch && ctx.onUnselectBranch(key) });
  items.push({ sep: true }, { id: 'copyName', label: 'Copy Branch Name to Clipboard', onClick: () => gitGraphCopyText(rb.name) });
  return gitGraphApplyMenuVisibility(items, ctx, 'remoteBranch');
}

// --- Tag label ---

/**
 * `ctx.tag` (built off a ref pill's per-commit data) only ever carries
 * {name, hash, annotated} — the tagger/date/message/objectHash fields the
 * View Details dialog displays live server-side (getGitGraphTagDetails)
 * and are fetched here, once, right before opening the dialog, rather
 * than requiring every menu-ctx builder to pre-fetch them for every tag pill
 * rendered. Falls back to the thin tag object when window.api isn't present
 * (matches every other dialog-open path's degrade-gracefully convention).
 */
export async function gitGraphOpenTagDetails(ctx: MenuCtx, tag: Partial<GgTag>): Promise<unknown> {
  let full = tag;
  const api = pageApi();
  if (api && typeof api.getGitGraphTagDetails === 'function') {
    try {
      const result = await api.getGitGraphTagDetails(ctx.projectId, ctx.folderPath, tag.name);
      if (result && result.ok && result.tag) full = Object.assign({}, tag, result.tag);
    } catch {
      /* fall back to the thin tag object below */
    }
  }
  return dialog('gitGraphShowTagDetailsDialog', { projectId: ctx.projectId, folderPath: ctx.folderPath, tag: full });
}

export function gitGraphBuildTagMenu(ctx: MenuCtx): GgMenuItem[] {
  const tag: Partial<GgTag> = ctx.tag || {};
  const items: GgMenuItem[] = [];
  if (tag.annotated) items.push({ id: 'viewDetails', label: 'View Details', onClick: () => gitGraphOpenTagDetails(ctx, tag) });
  items.push(
    { id: 'delete', label: 'Delete Tag…', danger: true, onClick: () => dialog('gitGraphShowDeleteTagDialog', dialogParams(ctx, { name: tag.name, remoteMatches: ctx.remotes })) },
    { id: 'push', label: 'Push Tag…', icon: gitGraphMenuIcon('push'), onClick: () => dialog('gitGraphShowPushTagDialog', dialogParams(ctx, { name: tag.name, remotes: ctx.remotes, defaultRemote: ctx.defaultRemoteName })) },
    { id: 'createArchive', label: 'Create Archive', icon: gitGraphMenuIcon('archive'), onClick: () => gitGraphRunCreateArchive(ctx, { ref: tag.name, refType: 'tag', suggestedName: tag.name }) },
    { sep: true },
    { id: 'copyName', label: 'Copy Tag Name to Clipboard', onClick: () => gitGraphCopyText(tag.name) },
  );
  return gitGraphApplyMenuVisibility(items, ctx, 'tag');
}

// --- Stash row ---

export function gitGraphBuildStashMenu(ctx: MenuCtx): GgMenuItem[] {
  const stash: NonNullable<MenuCtx['stash']> = ctx.stash || {};
  const stashRef = stash.ref || `stash@{${stash.index}}`;
  const items: GgMenuItem[] = [
    { id: 'apply', label: 'Apply Stash…', onClick: () => dialog('gitGraphShowApplyStashDialog', dialogParams(ctx, { stashRef, stashLabel: stash.message, defaults: defaultsOf(ctx, 'applyStash') })) },
    { id: 'createBranch', label: 'Create Branch from Stash…', icon: gitGraphMenuIcon('branch'), onClick: () => dialog('gitGraphShowStashCreateBranchDialog', dialogParams(ctx, { stashRef })) },
    { id: 'pop', label: 'Pop Stash…', onClick: () => dialog('gitGraphShowPopStashDialog', dialogParams(ctx, { stashRef, stashLabel: stash.message, defaults: defaultsOf(ctx, 'popStash') })) },
    { id: 'drop', label: 'Drop Stash…', danger: true, onClick: () => dialog('gitGraphShowDropStashDialog', dialogParams(ctx, { stashRef, stashLabel: stash.message })) },
    { sep: true },
    { id: 'copyName', label: 'Copy Stash Name to Clipboard', onClick: () => gitGraphCopyText(stash.message) },
    { id: 'copyHash', label: 'Copy Stash Hash to Clipboard', onClick: () => gitGraphCopyText(stash.hash) },
  ];
  return gitGraphApplyMenuVisibility(items, ctx, 'stash');
}

// --- Commit-details file row ---

/** Mark a file of a Code Review as reviewed, or as not; nothing without a review. */
function reviewItems(ctx: MenuCtx, file: Partial<GgFile>): GgMenuItem[] {
  const review = ctx.codeReview;
  if (!review) return [];
  const reviewed = !!(review.reviewedPaths && review.reviewedPaths.has(String(file.path)));
  return [{ id: 'markAsReviewed', label: reviewed ? 'Mark as Not Reviewed' : 'Mark as Reviewed', onClick: () => ctx.onMarkFileReviewed && ctx.onMarkFileReviewed(file.path, !reviewed) }];
}

export function gitGraphBuildFileMenu(ctx: MenuCtx): GgMenuItem[] {
  const file: Partial<GgFile> = ctx.file || {};
  const items: GgMenuItem[] = [
    { id: 'viewDiff', label: 'View Diff', onClick: () => ctx.onViewDiff && ctx.onViewDiff(file) },
    { id: 'viewFileAtRevision', label: 'View File at this Revision', onClick: () => ctx.onViewFileAtRevision && ctx.onViewFileAtRevision(file) },
  ];
  if (!file.isWorkingTreeSide) items.push({ id: 'viewDiffWithWorkingFile', label: 'View Diff with Working File', onClick: () => ctx.onViewDiffWithWorkingFile && ctx.onViewDiffWithWorkingFile(file) });
  if (file.existsOnDisk) items.push({ id: 'openFile', label: 'Open File', onClick: () => ctx.onOpenFile && ctx.onOpenFile(file) });
  items.push({ sep: true });
  items.push(...reviewItems(ctx, file));
  items.push({ sep: true });
  if (file.isHistoricalSingleCommit)
    items.push({ id: 'resetFileToRevision', label: 'Reset File to this Revision…', danger: true, onClick: () => dialog('gitGraphShowResetFileToRevisionDialog', dialogParams(ctx, { commitHash: file.revisionHash, commitShortHash: file.revisionShortHash, relativePath: file.relativePath || file.path })) });
  items.push({ sep: true }, { id: 'copyAbsolutePath', label: 'Copy Absolute File Path to Clipboard', onClick: () => gitGraphCopyText(file.absolutePath) }, { id: 'copyRelativePath', label: 'Copy Relative File Path to Clipboard', onClick: () => gitGraphCopyText(file.relativePath || file.path) });
  return gitGraphApplyMenuVisibility(items, ctx, 'commitDetailsViewFile');
}

// --- Table column header row ---

export function gitGraphBuildColumnHeaderMenu(ctx: MenuCtx): GgMenuItem[] {
  const header = ctx.columnHeader || {};
  const visibility = header.columnVisibility || {};
  const order = header.commitsOrder || 'date';
  const checkIcon = (on: boolean): string => (on ? gitGraphMenuIcon('check', 12) : '');
  // `checked` is an explicit, icon-independent signal (the icon is only the
  // visual rendering of it) so a toggle/radio's active state is testable
  // without depending on a PICONS.check glyph actually being registered yet.
  const toggle = (col: string, label: string): GgMenuItem => ({ label, icon: checkIcon(!!visibility[col]), checked: !!visibility[col], onClick: () => ctx.onColumnVisibilityChange && ctx.onColumnVisibilityChange(col, !visibility[col]) });
  const radio = (value: string, label: string): GgMenuItem => ({ label, icon: checkIcon(order === value), checked: order === value, onClick: () => ctx.onCommitsOrderChange && ctx.onCommitsOrderChange(value) });
  return [toggle('date', 'Date'), toggle('author', 'Author'), toggle('commit', 'Commit'), { sep: true }, radio('date', 'Order: Date'), radio('author-date', 'Order: Author Date'), radio('topo', 'Order: Topological')];
}

// --- Link element ---

export function gitGraphBuildLinkMenu(ctx: MenuCtx): GgMenuItem[] {
  const link = ctx.link || {};
  return [{ label: 'Copy Link to Clipboard', onClick: () => gitGraphCopyText(link.url) }];
}

/**
 * Applies GlobalPrefs.contextMenuActionsVisibility (set via the Advanced
 * Settings JSON editor) to a built item list: an item carrying `id: '<key>'`
 * is dropped when ctx.contextMenuActionsVisibility[category][key] is
 * explicitly false. Also collapses any separator left doubled, leading, or
 * trailing by a removed item, so hiding one action never leaves a visibly
 * broken menu.
 */
export function gitGraphApplyMenuVisibility(items: readonly GgMenuItem[], ctx: MenuCtx, category: string): GgMenuItem[] {
  const visibility = (ctx.contextMenuActionsVisibility && ctx.contextMenuActionsVisibility[category]) || {};
  const kept = items.filter((item) => !(item.id && visibility[item.id] === false));
  const collapsed: GgMenuItem[] = [];
  for (const item of kept) {
    const last = collapsed.at(-1);
    if (item.sep && (!last || last.sep)) continue;
    collapsed.push(item);
  }
  while (collapsed.length && present(collapsed.at(-1), 'last item of the menu').sep) collapsed.pop();
  return collapsed;
}

/** The page's icon of that name (PICONS), '' when it has none. */
export function gitGraphMenuIcon(name: string, size?: number): string {
  const icons: Record<string, unknown> = pageDeps.PICONS();
  if (isMenuIcon(icons[name])) return icons[name](size || 12);
  return '';
}

// --- Dispatch: reads the B.3.2 data-gg-* attributes off the clicked element
// (or the nearest ancestor carrying them) and picks the right builder. The
// combined local+remote pill's dual hit-region routing lives here:
// a click on the region carrying data-gg-kind="remote-branch", or on a
// data-gg-kind="branch" region whose own data-gg-ref-type is "remote", both
// route to the remote-branch menu; every other "branch" region routes local. ---

/** The builder of each kind of target (a branch of a remote counts as "remote-branch"). */
const MENU_OF_KIND = new Map<string | null, (ctx: MenuCtx) => GgMenuItem[]>([
  ['commit', gitGraphBuildCommitMenu],
  ['uncommitted', gitGraphBuildUncommittedMenu],
  ['branch', gitGraphBuildLocalBranchMenu],
  ['remote-branch', gitGraphBuildRemoteBranchMenu],
  ['tag', gitGraphBuildTagMenu],
  ['stash', gitGraphBuildStashMenu],
  ['file', gitGraphBuildFileMenu],
  ['column-header', gitGraphBuildColumnHeaderMenu],
  ['link', gitGraphBuildLinkMenu],
]);

/** Pure: returns the item array for whichever target `el` identifies, or null for an unknown kind. */
export function gitGraphBuildMenuItems(el: Element | null | undefined, ctx: MenuCtx): GgMenuItem[] | null {
  const target = gitGraphReadTargetAttrs(el);
  const kind = target.kind === 'branch' && target.refType === 'remote' ? 'remote-branch' : target.kind;
  const build = MENU_OF_KIND.get(kind);
  return build ? build(ctx) : null;
}

/** Builds the right menu for `el` and opens it via the shared showContextMenu (ui/context-menu.ts, published under that name). */
export function gitGraphShowContextMenu(el: Element | null | undefined, ctx: MenuCtx, position: unknown): GgMenuItem[] | null {
  const items = gitGraphBuildMenuItems(el, ctx);
  if (items) pageDeps.showContextMenu(items, position);
  return items;
}
