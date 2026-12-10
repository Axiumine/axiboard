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
import type { MenuItem } from '../../../ui/menu-model';
import { pageDeps } from '../page-deps';
import { pageApi } from '../shared/page-api';

/** An item of a Git Graph menu: showContextMenu's, with the id the menu visibility preferences name it by and the state of a toggle. */
export interface GgMenuItem extends MenuItem {
  id?: string;
  checked?: boolean;
}

export interface GgRemote { name: string; url?: string }
export interface GgHead { hash?: string | null; branch?: string | null }
export interface GgCommit { hash: string; shortHash?: string; subject?: string; parents?: string[]; children?: { hash?: string; parents?: string[] }[] }
export interface GgFile {
  path: string; relativePath?: string; absolutePath?: string; status?: string; existsOnDisk?: boolean;
  isWorkingTreeSide?: boolean; isHistoricalSingleCommit?: boolean; revisionHash?: string; revisionShortHash?: string;
}
export interface GgTag { name: string; hash?: string; annotated?: boolean }
export type SelectedBranchKeys = 'all' | Set<string> | string[] | null | undefined;
export interface IssueLinking { regex?: string; url?: string }
export interface PullRequestProvider {
  kind?: string; name?: string; templateUrl?: string; sourceRemote?: string; destRemote?: string; destBranch?: string;
}

/** What the History view gives a menu builder (the fields each menu reads). */
export interface MenuCtx {
  projectId?: string;
  folderPath?: string;
  refresh?: () => void;
  onActionError?: (message: string) => void;
  head?: GgHead;
  remotes?: GgRemote[];
  localBranches?: { name: string; hash?: string }[];
  selectedBranchKeys?: SelectedBranchKeys;
  onSelectBranch?: (key: string) => void;
  onUnselectBranch?: (key: string) => void;
  issueLinking?: IssueLinking | null;
  pullRequestProvider?: PullRequestProvider | null;
  defaultBranch?: string;
  defaultRemoteName?: string;
  dialogDefaults?: Record<string, unknown> | null;
  contextMenuActionsVisibility?: Record<string, Record<string, unknown> | undefined>;
  onColumnVisibilityChange?: (column: string, visible: boolean) => void;
  onCommitsOrderChange?: (order: string) => void;
  /** The Uncommitted Changes in a window of their own (its id and name kept from when it opened the Changes view). */
  onOpenSourceControlView?: () => void;
  codeReview?: { key?: string; reviewedPaths?: Set<string> } | null;
  onMarkFileReviewed?: (path: string, reviewed: boolean) => void;
  onViewDiff?: (file: GgFile) => void;
  onViewFileAtRevision?: (file: GgFile) => void;
  onViewDiffWithWorkingFile?: (file: GgFile) => void;
  onOpenFile?: (file: GgFile) => void;
  compareBase?: { hash: string; label: string } | null;
  isChecked?: (hash: string) => boolean;
  onSelectForCompare?: (hash: string) => void;
  onCompare?: (hash: string) => void;
  hasUntrackedFiles?: boolean;
  tags?: string[];
  commit?: GgCommit;
  localBranch?: { name: string; hash?: string };
  remoteBranch?: { remote: string; name: string; hash?: string };
  remoteBranchesByLocalName?: Record<string, { remote: string }[]>;
  tag?: GgTag;
  stash?: { hash?: string; index?: number; ref?: string; branch?: string; message?: string };
  file?: GgFile;
  columnHeader?: { columnVisibility?: Record<string, boolean>; commitsOrder?: string };
  link?: { url?: string };
  [key: string]: unknown;
}

type Api = ReturnType<typeof pageApi>;
interface ActionResult { cancelled?: boolean; error?: string; ok?: boolean; [key: string]: unknown }

// --- Small shared helpers ---

/** One of the dialogs (dialogs.ts), by name, through page-deps.ts. */
function dialog(name: string, params: Record<string, unknown>): unknown {
  return (pageDeps as unknown as Record<string, (params: Record<string, unknown>) => unknown>)[name]!(params);
}

/** The fields every dialog takes, then its own. */
const dialogParams = (ctx: MenuCtx, extra: Record<string, unknown>): Record<string, unknown> => ({
  projectId: ctx.projectId, folderPath: ctx.folderPath, refresh: ctx.refresh, ...extra,
});

/** The dialog's defaults a user set (GlobalPrefs.dialogDefaults). */
const defaultsOf = (ctx: MenuCtx, key: string): unknown => ctx.dialogDefaults && ctx.dialogDefaults[key];

export function gitGraphCopyText(text: unknown): void {
  const api = pageApi();
  if (api && api.writeClipboard) api.writeClipboard(text == null ? '' : String(text));
}

export function gitGraphOpenExternal(url: string): void {
  const api = pageApi();
  if (api && api.openExternal) api.openExternal(url);
}

/** Runs a non-dialog ("immediate") whitelisted action, reports git's stderr, then refreshes. */
export async function gitGraphRunImmediateAction(ctx: MenuCtx, actionId: string, params?: unknown): Promise<ActionResult | null> {
  const api: Api = pageApi();
  if (!(api && api.runGitGraphAction)) return null;
  const result = await api.runGitGraphAction(ctx.projectId, ctx.folderPath, actionId, params) as ActionResult | null;
  if (!result || result.cancelled) return result || null;
  if (result.error) { if (typeof ctx.onActionError === 'function') ctx.onActionError(result.error); return null; }
  if (typeof ctx.refresh === 'function') ctx.refresh();
  return result;
}

/**
 * "Create Archive" never sends a destination path itself — main.js shows the
 * real native Save dialog and only ever hands createArchive the path *that*
 * returned, so a script running in this renderer can never point the write
 * at an arbitrary file. `suggestedName` is only a filename hint for the
 * dialog, not a path.
 */
export async function gitGraphRunCreateArchive(
  ctx: MenuCtx,
  { ref, refType, remote, suggestedName }: { ref: string; refType?: string; remote?: string; suggestedName?: string },
): Promise<ActionResult | null> {
  const api: Api = pageApi();
  if (!(api && api.saveGitGraphArchive)) return null;
  const result = await api.saveGitGraphArchive(ctx.projectId, ctx.folderPath, { ref, refType, remote, suggestedName }) as ActionResult | null;
  if (!result || result.cancelled) return result || null;
  if (result.error) { if (typeof ctx.onActionError === 'function') ctx.onActionError(result.error); return null; }
  return result;
}

export function gitGraphIsBranchSelected(selectedBranchKeys: unknown, key: string): boolean {
  if (selectedBranchKeys === 'all') return true;
  if (!selectedBranchKeys) return false;
  const keys = selectedBranchKeys as { has?: unknown };
  if (typeof keys.has === 'function') return (selectedBranchKeys as Set<string>).has(key);
  if (Array.isArray(selectedBranchKeys)) return selectedBranchKeys.includes(key);
  return false;
}

export function gitGraphIsHeadCommit(ctx: MenuCtx): boolean {
  return !!(ctx.head && ctx.commit && ctx.head.hash && ctx.head.hash === ctx.commit.hash);
}

export function gitGraphIsCurrentBranchTip(ctx: MenuCtx): boolean {
  return !!(ctx.head && ctx.head.branch && ctx.commit && ctx.head.hash === ctx.commit.hash);
}

/** Drop… needs exactly one non-merge child, and a parent of its own to rebase onto (a root commit has none). */
export function gitGraphCommitDropVisible(commit: GgCommit | null | undefined): boolean {
  if (!commit) return false;
  const parents = commit.parents || [];
  if (parents.length === 0) return false; // root commit — nothing to rebase onto
  if (parents.length >= 2) return false; // merge commit
  const children = commit.children || [];
  if (children.length !== 1) return false;
  return (children[0].parents || []).length < 2;
}

/**
 * Best-effort "next tag" suggestion for the Add Tag dialog's Name field: of
 * the existing tag names that start with a leading integer (optionally after
 * a non-digit prefix, e.g. "v2.0"), bumps the highest one's leading number by
 * one and keeps the rest of the name as-is ("v2.0" -> "v3.0"). Returns '' when
 * no tag matches that shape, leaving the field for the user to fill in.
 */
export function gitGraphSuggestNextTagName(existingNames: readonly (string | null | undefined)[] | null | undefined): string {
  let best: { prefix: string; lead: number; rest: string } | null = null;
  for (const name of existingNames || []) {
    const m = /^(\D*)(\d+)(.*)$/.exec(name || '');
    if (!m) continue;
    const lead = Number(m[2]);
    if (!best || lead > best.lead) best = { prefix: m[1], lead, rest: m[3] };
  }
  return best ? `${best.prefix}${best.lead + 1}${best.rest}` : '';
}

// --- Issue Linking / Pull Request URL building ---

/** Substitutes a regex's capture groups into an "Issue URL" $1.."$8 template. */
export function gitGraphBuildIssueUrl(issueLinking: IssueLinking | null | undefined, text: string | null | undefined): string | null {
  if (!issueLinking || !issueLinking.regex || !issueLinking.url || !text) return null;
  let re: RegExp;
  try { re = new RegExp(issueLinking.regex); } catch { return null; }
  const m = re.exec(text);
  if (!m) return null;
  return issueLinking.url.replace(/\$([1-8])/g, (_, n: string) => (m[Number(n)] != null ? m[Number(n)] : ''));
}

export interface RemoteInfo { host: string; owner: string; repo: string }

/** Best-effort {host, owner, repo} extraction from an https://, ssh://, or git@ remote URL. */
export function gitGraphParseRemoteUrl(url: string | null | undefined): RemoteInfo | null {
  if (!url) return null;
  let m = /^[a-zA-Z][\w+.-]*:\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+?)(?:\.git)?\/?$/.exec(url);
  if (!m) m = /^[^@]+@([^:]+):(.+?)(?:\.git)?\/?$/.exec(url);
  if (!m) return null;
  const host = m[1];
  const parts = m[2].split('/').filter(Boolean);
  const repo = parts.pop() || '';
  const owner = parts.join('/');
  return { host, owner, repo };
}

export interface PullRequestInfo {
  sourceRemoteUrl?: string;
  sourceRemoteName?: string;
  sourceBranch?: string;
  destRemoteUrl?: string;
  destRemoteName?: string;
  destBranch?: string;
}

/** Built-in GitHub/GitLab/Bitbucket URL schemes, plus our own $1-$8 custom-provider mapping. */
export function gitGraphBuildPullRequestUrl(provider: PullRequestProvider | null | undefined, info: PullRequestInfo): string | null {
  if (!provider) return null;
  const src: Partial<RemoteInfo> = gitGraphParseRemoteUrl(info.sourceRemoteUrl) || {};
  const dst: Partial<RemoteInfo> = gitGraphParseRemoteUrl(info.destRemoteUrl) || src;
  const sourceBranch = info.sourceBranch as string;
  const destBranch = info.destBranch as string;
  if (provider.kind === 'github') {
    return `https://github.com/${dst.owner}/${dst.repo}/compare/${encodeURIComponent(destBranch)}...${encodeURIComponent(sourceBranch)}?expand=1`;
  }
  if (provider.kind === 'gitlab') {
    return `https://gitlab.com/${dst.owner}/${dst.repo}/-/merge_requests/new?merge_request%5Bsource_branch%5D=${encodeURIComponent(sourceBranch)}&merge_request%5Btarget_branch%5D=${encodeURIComponent(destBranch)}`;
  }
  if (provider.kind === 'bitbucket') {
    return `https://bitbucket.org/${dst.owner}/${dst.repo}/pull-requests/new?source=${encodeURIComponent(sourceBranch)}&dest=${encodeURIComponent(destBranch)}`;
  }
  if (provider.kind === 'custom' && provider.templateUrl) {
    const values = [
      info.sourceRemoteName || '', src.owner || '', src.repo || '', sourceBranch || '',
      info.destRemoteName || '', dst.owner || '', dst.repo || '', destBranch || '',
    ];
    return provider.templateUrl.replace(/\$([1-8])/g, (_, n: string) => values[Number(n) - 1] || '');
  }
  return null;
}

export function gitGraphResolvePullRequestUrl(ctx: MenuCtx, branchName: string, remoteName?: string): string | null {
  const provider = ctx.pullRequestProvider;
  if (!provider || !ctx.remotes || !ctx.remotes.length) return null;
  const remotes = ctx.remotes;
  const sourceRemoteName = provider.sourceRemote || remoteName || remotes[0].name;
  const sourceRemote = remotes.find(r => r.name === sourceRemoteName) || remotes[0];
  const destRemoteName = provider.destRemote || sourceRemoteName;
  const destRemote = remotes.find(r => r.name === destRemoteName) || sourceRemote;
  return gitGraphBuildPullRequestUrl(provider, {
    sourceRemoteUrl: sourceRemote.url, sourceRemoteName: sourceRemote.name, sourceBranch: branchName,
    destRemoteUrl: destRemote.url, destRemoteName: destRemote.name,
    destBranch: provider.destBranch || ctx.defaultBranch || 'main',
  });
}

// --- Commit row ---

/** The knowledge links' items of a menu (knowledge/links.tsx). */
function knowledgeItems(ctx: MenuCtx, kind: string, commit?: GgCommit): GgMenuItem[] {
  const items = pageDeps.knGitMenuItems as unknown as (ctx: MenuCtx, kind: string, commit?: GgCommit) => GgMenuItem[];
  return commit === undefined ? items(ctx, kind) : items(ctx, kind, commit);
}

/** Compare, at the top of the menu of a commit and of Uncommitted Changes:
 * Compare with the commit open (or the only one ticked), and the tick of the
 * History's first column. */
export function gitGraphCompareMenuItems(ctx: MenuCtx, hash: string): GgMenuItem[] {
  const base = ctx.compareBase && ctx.compareBase.hash !== hash ? ctx.compareBase : null;
  const checked = !!(ctx.isChecked && ctx.isChecked(hash));
  const items: GgMenuItem[] = [];
  if (base) items.push({ id: 'compareWithSelected', label: `Compare with ${base.label}`, onClick: () => ctx.onCompare && ctx.onCompare(hash) });
  items.push({ id: 'selectForCompare', label: checked ? 'Unselect for Compare' : 'Select for Compare', onClick: () => ctx.onSelectForCompare && ctx.onSelectForCompare(hash) });
  items.push({ sep: true });
  return items;
}

export function gitGraphBuildCommitMenu(ctx: MenuCtx): GgMenuItem[] {
  const commit = ctx.commit || ({} as GgCommit);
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
      { id: 'rebase', label: 'Rebase current branch on this Commit…', icon: gitGraphMenuIcon('rebase'), onClick: () => dialog('gitGraphShowRebaseDialog', dialogParams(ctx, { currentBranch: ctx.head && ctx.head.branch, upstream: commit.hash, upstreamRefType: 'hash', upstreamLabel: commit.shortHash, defaults: defaultsOf(ctx, 'rebase') })) },
    );
  }
  items.push(
    { id: 'resetCurrentBranchToCommit', label: 'Reset current branch to this Commit…', icon: gitGraphMenuIcon('reset'), onClick: () => dialog('gitGraphShowResetToCommitDialog', dialogParams(ctx, { currentBranch: ctx.head && ctx.head.branch, commitHash: commit.hash, commitShortHash: commit.shortHash, defaults: defaultsOf(ctx, 'resetCurrentBranchToCommit') })) },
    { sep: true },
    ...knowledgeItems(ctx, 'commit', commit),
    { id: 'copyHash', label: 'Copy Commit Hash to Clipboard', onClick: () => gitGraphCopyText(commit.hash) },
    { id: 'copySubject', label: 'Copy Commit Subject to Clipboard', onClick: () => gitGraphCopyText(commit.subject) },
  );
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

export function gitGraphBuildLocalBranchMenu(ctx: MenuCtx): GgMenuItem[] {
  const branch = ctx.localBranch || ({} as { name: string });
  const isCurrent = !!(ctx.head && ctx.head.branch === branch.name);
  const key = branch.name;
  const selected = gitGraphIsBranchSelected(ctx.selectedBranchKeys, key);
  const items: GgMenuItem[] = [];
  if (!isCurrent) items.push({ id: 'checkout', label: 'Checkout Branch', onClick: () => gitGraphRunImmediateAction(ctx, 'checkoutBranchImmediate', { name: branch.name }) });
  items.push({ id: 'rename', label: 'Rename Branch…', onClick: () => dialog('gitGraphShowRenameBranchDialog', dialogParams(ctx, { oldName: branch.name })) });
  if (!isCurrent) items.push({ id: 'delete', label: 'Delete Branch…', danger: true, onClick: () => dialog('gitGraphShowDeleteBranchDialog', dialogParams(ctx, { name: branch.name, remoteMatches: ((ctx.remoteBranchesByLocalName && ctx.remoteBranchesByLocalName[branch.name]) || []).map(r => ({ name: r.remote })), defaults: defaultsOf(ctx, 'deleteBranch') })) });
  items.push({ sep: true });
  if (!isCurrent) {
    items.push(
      { id: 'merge', label: 'Merge into current branch…', icon: gitGraphMenuIcon('merge'), onClick: () => dialog('gitGraphShowMergeDialog', dialogParams(ctx, { currentBranch: ctx.head && ctx.head.branch, ref: branch.name, refType: 'branch', refLabel: branch.name, defaults: defaultsOf(ctx, 'merge') })) },
      { id: 'rebase', label: 'Rebase current branch on Branch…', icon: gitGraphMenuIcon('rebase'), onClick: () => dialog('gitGraphShowRebaseDialog', dialogParams(ctx, { currentBranch: ctx.head && ctx.head.branch, upstream: branch.name, upstreamRefType: 'branch', upstreamLabel: branch.name, defaults: defaultsOf(ctx, 'rebase') })) },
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
  const rb = ctx.remoteBranch || ({} as { remote: string; name: string });
  const key = `${rb.remote}/${rb.name}`;
  const selected = gitGraphIsBranchSelected(ctx.selectedBranchKeys, key);
  const localMatch = (ctx.localBranches || []).find(b => b.name === rb.name);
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
export async function gitGraphOpenTagDetails(ctx: MenuCtx, tag: GgTag): Promise<unknown> {
  let full: GgTag = tag;
  const api = pageApi();
  if (api && typeof api.getGitGraphTagDetails === 'function') {
    try {
      const result = await api.getGitGraphTagDetails(ctx.projectId, ctx.folderPath, tag.name) as { ok?: boolean; tag?: Partial<GgTag> } | null;
      if (result && result.ok && result.tag) full = Object.assign({}, tag, result.tag);
    } catch { /* fall back to the thin tag object below */ }
  }
  return dialog('gitGraphShowTagDetailsDialog', { projectId: ctx.projectId, folderPath: ctx.folderPath, tag: full });
}

export function gitGraphBuildTagMenu(ctx: MenuCtx): GgMenuItem[] {
  const tag = ctx.tag || ({} as GgTag);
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
  const stash = ctx.stash || ({} as NonNullable<MenuCtx['stash']>);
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

export function gitGraphBuildFileMenu(ctx: MenuCtx): GgMenuItem[] {
  const file = ctx.file || ({} as GgFile);
  const items: GgMenuItem[] = [
    { id: 'viewDiff', label: 'View Diff', onClick: () => ctx.onViewDiff && ctx.onViewDiff(file) },
    { id: 'viewFileAtRevision', label: 'View File at this Revision', onClick: () => ctx.onViewFileAtRevision && ctx.onViewFileAtRevision(file) },
  ];
  if (!file.isWorkingTreeSide) items.push({ id: 'viewDiffWithWorkingFile', label: 'View Diff with Working File', onClick: () => ctx.onViewDiffWithWorkingFile && ctx.onViewDiffWithWorkingFile(file) });
  if (file.existsOnDisk) items.push({ id: 'openFile', label: 'Open File', onClick: () => ctx.onOpenFile && ctx.onOpenFile(file) });
  items.push({ sep: true });
  const reviewed = !!(ctx.codeReview && ctx.codeReview.reviewedPaths && ctx.codeReview.reviewedPaths.has(file.path));
  if (ctx.codeReview && !reviewed) items.push({ id: 'markAsReviewed', label: 'Mark as Reviewed', onClick: () => ctx.onMarkFileReviewed && ctx.onMarkFileReviewed(file.path, true) });
  if (ctx.codeReview && reviewed) items.push({ id: 'markAsReviewed', label: 'Mark as Not Reviewed', onClick: () => ctx.onMarkFileReviewed && ctx.onMarkFileReviewed(file.path, false) });
  items.push({ sep: true });
  if (file.isHistoricalSingleCommit) items.push({ id: 'resetFileToRevision', label: 'Reset File to this Revision…', danger: true, onClick: () => dialog('gitGraphShowResetFileToRevisionDialog', dialogParams(ctx, { commitHash: file.revisionHash, commitShortHash: file.revisionShortHash, relativePath: file.relativePath || file.path })) });
  items.push(
    { sep: true },
    { id: 'copyAbsolutePath', label: 'Copy Absolute File Path to Clipboard', onClick: () => gitGraphCopyText(file.absolutePath) },
    { id: 'copyRelativePath', label: 'Copy Relative File Path to Clipboard', onClick: () => gitGraphCopyText(file.relativePath || file.path) },
  );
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
  return [
    toggle('date', 'Date'),
    toggle('author', 'Author'),
    toggle('commit', 'Commit'),
    { sep: true },
    radio('date', 'Order: Date'),
    radio('author-date', 'Order: Author Date'),
    radio('topo', 'Order: Topological'),
  ];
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
  const kept = items.filter(item => !(item.id && visibility[item.id] === false));
  const collapsed: GgMenuItem[] = [];
  for (const item of kept) {
    if (item.sep && (!collapsed.length || collapsed[collapsed.length - 1].sep)) continue;
    collapsed.push(item);
  }
  while (collapsed.length && collapsed[collapsed.length - 1].sep) collapsed.pop();
  return collapsed;
}

/** The page's icon of that name (PICONS), '' when it has none. */
export function gitGraphMenuIcon(name: string, size?: number): string {
  const icons = pageDeps.PICONS() as Record<string, unknown>;
  if (typeof icons[name] === 'function') return (icons[name] as (size: number) => string)(size || 12);
  return '';
}

// --- Dispatch: reads the B.3.2 data-gg-* attributes off the clicked element
// (or the nearest ancestor carrying them) and picks the right builder. The
// combined local+remote pill's dual hit-region routing lives here:
// a click on the region carrying data-gg-kind="remote-branch", or on a
// data-gg-kind="branch" region whose own data-gg-ref-type is "remote", both
// route to the remote-branch menu; every other "branch" region routes local. ---

export function gitGraphClosestAttr(el: Element | null | undefined, attr: string): string | null {
  let node: Element | null | undefined = el;
  while (node && typeof node.getAttribute === 'function') {
    const value = node.getAttribute(attr);
    if (value != null) return value;
    node = node.parentElement;
  }
  return null;
}

export interface TargetAttrs {
  kind: string | null;
  hash: string | null;
  refName: string | null;
  remote: string | null;
  refType: string | null;
  filePath: string | null;
}

export function gitGraphReadTargetAttrs(el: Element | null | undefined): TargetAttrs {
  return {
    kind: gitGraphClosestAttr(el, 'data-gg-kind'),
    hash: gitGraphClosestAttr(el, 'data-gg-hash'),
    refName: gitGraphClosestAttr(el, 'data-gg-ref-name'),
    remote: gitGraphClosestAttr(el, 'data-gg-remote'),
    refType: gitGraphClosestAttr(el, 'data-gg-ref-type'),
    filePath: gitGraphClosestAttr(el, 'data-gg-file-path'),
  };
}

/** Pure: returns the item array for whichever target `el` identifies, or null for an unknown kind. */
export function gitGraphBuildMenuItems(el: Element | null | undefined, ctx: MenuCtx): GgMenuItem[] | null {
  const target = gitGraphReadTargetAttrs(el);
  switch (target.kind) {
    case 'commit': return gitGraphBuildCommitMenu(ctx);
    case 'uncommitted': return gitGraphBuildUncommittedMenu(ctx);
    case 'branch': return target.refType === 'remote' ? gitGraphBuildRemoteBranchMenu(ctx) : gitGraphBuildLocalBranchMenu(ctx);
    case 'remote-branch': return gitGraphBuildRemoteBranchMenu(ctx);
    case 'tag': return gitGraphBuildTagMenu(ctx);
    case 'stash': return gitGraphBuildStashMenu(ctx);
    case 'file': return gitGraphBuildFileMenu(ctx);
    case 'column-header': return gitGraphBuildColumnHeaderMenu(ctx);
    case 'link': return gitGraphBuildLinkMenu(ctx);
    default: return null;
  }
}

/** Builds the right menu for `el` and opens it via the shared showContextMenu (ui/context-menu.ts, published under that name). */
export function gitGraphShowContextMenu(el: Element | null | undefined, ctx: MenuCtx, position: unknown): GgMenuItem[] | null {
  const items = gitGraphBuildMenuItems(el, ctx);
  if (items) pageDeps.showContextMenu(items as never, position as never);
  return items;
}
