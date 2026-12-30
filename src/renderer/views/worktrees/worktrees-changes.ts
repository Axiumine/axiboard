// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees tab's "Uncommitted and unpushed" panel and "Remove merged"
// list: typed twins of the pure text and HTML helpers of
// the former project-worktrees-view.js (wtChangeLetter ... wtDiffHtml,
// wtMergedListHtml, wtPatternsText). The dialogs themselves are not here. The
// Git tab's helpers (fileIconHtml, gitDiffLines) are looked up by name when
// a function runs, as legacy does.
import { textOr } from '../../../common/unknown-values';
import { escapeHtml, formatDate } from '../../ui/utils';
import { pageDeps, pageHas } from './page-deps';
import { PICONS } from './worktrees-icons';
import { pathBasename, wtPlural, wtRowPath } from './worktrees-list';
import type { LiveSession, WorktreeRepo } from './worktrees-list';

/** A value inside a quoted attribute (legacy wtAttr). */
export function wtAttr(value: unknown): string {
  const sent: unknown = value ?? '';
  return String(sent).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// --- What main's worktrees.js sends for the panel ---

export interface WtChange {
  path: string;
  oldPath?: string | null;
  status: string;
  indexStatus?: string | null;
  worktreeStatus?: string | null;
}

export interface WtStats {
  insertions?: number | null;
  deletions?: number | null;
}

export interface WtCommit extends WtStats {
  hash?: string;
  shortHash?: string;
  subject?: string;
  author?: string;
  time?: number | string | null;
  files?: number | null;
}

export interface WtUnpushed {
  /** 'upstream', 'remotes', 'local' or 'none'. */
  kind: string;
  total?: number;
  base?: string;
  commits?: WtCommit[];
  truncated?: boolean;
}

export interface WtChangesInfo {
  /** A Mercurial share: its commits stay in the repository when it goes. */
  hg?: boolean;
  shelved?: number;
  branch?: string | null;
  head?: string | null;
  detached?: boolean;
  operation?: string | null;
  behind?: number;
  changes?: WtChange[];
  changesTotal?: number | null;
  stats?: WtStats | null;
  unpushed?: WtUnpushed | null | undefined;
  lastCommit?: { subject?: string } | null;
}

// --- Words ---

const WT_CHANGE_LETTERS: Record<string, string> = { conflicted: '!', untracked: 'U', added: 'A', deleted: 'D', renamed: 'R', modified: 'M' };

export function wtChangeLetter(change: WtChange): string {
  return WT_CHANGE_LETTERS[change.status] || 'M';
}

/** Staged, unstaged, both, untracked or conflicted, in words. */
export function wtChangeState(change: WtChange): string {
  if (change.status === 'untracked') return 'Untracked';
  if (change.status === 'conflicted') return 'Conflicted';
  const staged = !!change.indexStatus && change.indexStatus !== ' ' && change.indexStatus !== '?';
  const unstaged = !!change.worktreeStatus && change.worktreeStatus !== ' ' && change.worktreeStatus !== '?';
  if (staged && unstaged) return 'Staged + unstaged';
  return staged ? 'Staged' : 'Unstaged';
}

/** Where the commits were compared, in words: "origin/feat", "any remote branch", "main". */
export function wtUnpushedBase(unpushed: WtUnpushed | null | undefined): string | undefined {
  if (!unpushed) return '';
  if (unpushed.kind === 'upstream' || unpushed.kind === 'local') return unpushed.base;
  if (unpushed.kind === 'remotes') return 'any remote branch';
  return '';
}

const changedFiles = (info: WtChangesInfo): number => info.changesTotal ?? (info.changes || []).length;

const operationLine = ({ operation }: WtChangesInfo): string => (operation ? `A ${operation} is in progress here.` : '');

const lostWithWorktree = (count: number, word: string): string => `${wtPlural(count, word)}: removing the worktree loses ${count === 1 ? 'it' : 'them'}.`;

/** What removing the worktree does to the commits that are not pushed. */
function unpushedLine({ detached, branch }: WtChangesInfo, unpushed: WtUnpushed, commits: number): string {
  const these = commits === 1 ? 'it' : 'them';
  const some = wtPlural(commits, 'commit');
  if (unpushed.kind === 'local') {
    const fate = detached ? ` On no branch: removing the worktree leaves ${these} only in git's reflog.` : ` The branch ${branch} keeps ${these} unless you delete it.`;
    return `${some} not in ${unpushed.base} (the repository has no remote).${fate}`;
  }
  if (detached) return `${some} on no branch and no remote: removing the worktree leaves ${these} only in git's reflog.`;
  const where = unpushed.kind === 'upstream' ? `pushed to ${unpushed.base}` : 'on any remote (the branch has no upstream)';
  return `${some} not ${where}. Removing the worktree keeps the branch ${branch}; deleting the branch too loses ${these}.`;
}

/** Why removing a worktree with nothing to lose loses no work. */
function safeLine({ kind, base }: WtUnpushed): string {
  if (kind === 'none') return 'Nothing uncommitted. There is no remote to check the commits against.';
  if (kind === 'local') return `Nothing uncommitted, and every commit is in ${base}: removing it loses no work.`;
  return `Nothing uncommitted, and every commit is on ${kind === 'upstream' ? base : 'a remote branch'}: removing it loses no work.`;
}

const behindLine = (behind: number | undefined, base: string | undefined): string => (behind ? `${wtPlural(behind, 'commit')} behind ${base || 'its upstream'}.` : '');

/**
 * Whether the worktree can go without losing work, as { safe, lines }: what
 * is uncommitted, what is not pushed, and what removing it does to each.
 */
export function wtChangesVerdict(info: WtChangesInfo): { safe: boolean; lines: string[] } {
  if (info.hg) return hgVerdict(info);
  const files = changedFiles(info);
  const unpushed: WtUnpushed = info.unpushed || { kind: 'none', total: 0 };
  const commits = unpushed.total || 0;
  const safe = !files && !commits && !info.operation;
  const lines = [operationLine(info), files ? lostWithWorktree(files, 'uncommitted file') : '', commits ? unpushedLine(info, unpushed, commits) : '', safe ? safeLine(unpushed) : '', behindLine(info.behind, unpushed.base)].filter(Boolean);
  return { safe, lines };
}

/** A share's commits are the repository's: they stay when it goes. */
function commitsThatStay({ unpushed }: WtChangesInfo): string {
  const count = unpushed?.total || 0;
  if (!count) return '';
  const where = unpushed?.kind === 'local' ? ['in', unpushed.base].join(' ') : 'pushed';
  const stay = count === 1 ? 'It stays' : 'They stay';
  return `${wtPlural(count, 'commit')} not ${where}. ${stay} in the repository after the worktree is removed.`;
}

/** A share's verdict: only what its own folder holds goes with it. */
function hgVerdict(info: WtChangesInfo): { safe: boolean; lines: string[] } {
  const files = changedFiles(info);
  const risks = [operationLine(info), files ? lostWithWorktree(files, 'uncommitted file') : '', info.shelved ? lostWithWorktree(info.shelved, 'shelved change') : ''].filter(Boolean);
  const safe = !risks.length;
  return { safe, lines: [...risks, safe ? 'Nothing uncommitted: removing it loses no work.' : '', commitsThatStay(info)].filter(Boolean) };
}

export function wtStatsText(stats: WtStats | null | undefined): string {
  if (!stats || (!stats.insertions && !stats.deletions)) return '';
  return `+${stats.insertions || 0} −${stats.deletions || 0}`;
}

// --- Markup ---

/** What a file row shows: its name, the folder, the title and the icon markup of the Git tab (empty when it is not loaded). */
export function wtChangeRowParts(change: WtChange): { name: string; dir: string; title: string; icon: string } {
  const name = pathBasename(change.path) || change.path;
  const slash = change.path.lastIndexOf('/');
  const dir = slash > 0 ? change.path.slice(0, slash) : '';
  const icon = pageHas.fileIcons ? pageDeps.fileIconHtml(name) : '';
  const renamed = change.oldPath ? `${change.oldPath} → ${change.path}` : change.path;
  return { name, dir, title: `${renamed}\n${wtChangeState(change)}`, icon };
}

/** What is inside a file row's button, as markup. */
export function wtChangeRowInnerHtml(change: WtChange, parts = wtChangeRowParts(change)): string {
  const { name, dir, icon } = parts;
  return `
      <span class="wt-ch-chevron">${PICONS.chevronRight(10)}</span>
      <span class="git-file-code ${wtAttr(change.status)}">${escapeHtml(wtChangeLetter(change))}</span>
      ${icon}
      <span class="wt-ch-name mono">${escapeHtml(name)}</span>
      <span class="wt-ch-dir">${escapeHtml(dir)}</span>
      <span class="wt-ch-state">${escapeHtml(wtChangeState(change))}</span>
    `;
}

export function wtChangeRowHtml(change: WtChange, index: number): string {
  const parts = wtChangeRowParts(change);
  return `
    <button type="button" class="wt-ch-file" data-file="${index}" aria-expanded="false" title="${wtAttr(parts.title)}">${wtChangeRowInnerHtml(change, parts)}</button>
    <div class="wt-ch-diff" data-diff="${index}" hidden></div>`;
}

/** The head of the uncommitted section: the files (all of them, not only the listed ones) and the line counts. */
export function wtChangesSectionParts(info: WtChangesInfo): { changes: WtChange[]; total: number; meta: string } {
  const changes = info.changes || [];
  const total = info.changesTotal ?? changes.length;
  const meta = [total ? wtPlural(total, 'file') : '', wtStatsText(info.stats)].filter(Boolean).join(' · ');
  return { changes, total, meta };
}

/** The uncommitted files that are listed, and how many there are when not all of them are. */
function changeListHtml(changes: readonly WtChange[], total: number): string {
  const rows = changes.map((change, i) => wtChangeRowHtml(change, i)).join('');
  const more = total > changes.length ? `<div class="add-project-hint wt-hint">The first ${changes.length} of ${total} are listed.</div>` : '';
  return `<div class="wt-ch-list">${rows}</div>${more}`;
}

export function wtChangesSectionHtml(info: WtChangesInfo): string {
  const { changes, total, meta } = wtChangesSectionParts(info);
  const list = changes.length ? changeListHtml(changes, total) : '<div class="wt-ch-empty">Nothing to commit: the working tree is clean.</div>';
  return `
    <section class="wt-ch-section">
      <div class="wt-ch-head"><span class="wt-ch-title">Uncommitted changes</span><span class="wt-ch-meta">${escapeHtml(meta)}</span></div>
      ${list}
    </section>`;
}

/** What a commit row shows: the hash, the subject, the line under it and the title. */
export function wtCommitRowParts(commit: WtCommit): { hash: string; subject: string; meta: string; title: string } {
  const when = commit.time ? formatDate(new Date(commit.time)) : '';
  const stat = [commit.files ? wtPlural(commit.files, 'file') : '', wtStatsText(commit)].filter(Boolean).join(' ');
  const title = [commit.hash, commit.time ? new Date(commit.time).toLocaleString() : '', commit.author].filter(Boolean).join('\n');
  return {
    hash: commit.shortHash || textOr(commit.hash).slice(0, 7),
    subject: commit.subject || '(no message)',
    meta: [commit.author, when, stat].filter(Boolean).join(' · '),
    title,
  };
}

export function wtCommitRowHtml(commit: WtCommit): string {
  const { hash, subject, meta, title } = wtCommitRowParts(commit);
  return `
    <div class="wt-ch-commit" title="${wtAttr(title)}">
      <span class="wt-ch-hash mono">${escapeHtml(hash)}</span>
      <span class="wt-ch-subject">${escapeHtml(subject)}</span>
      <span class="wt-ch-commit-meta">${escapeHtml(meta)}</span>
    </div>`;
}

/** The unpushed section: its head line, what an empty list says, the commits and the repository's unpushed record. */
export function wtCommitsSectionParts(info: WtChangesInfo): { unpushed: WtUnpushed; meta: string; empty: string; commits: WtCommit[] } {
  const unpushed: WtUnpushed = info.unpushed || { kind: 'none', total: 0, commits: [] };
  const base = wtUnpushedBase(unpushed);
  let meta: string;
  let empty: string;
  if (unpushed.kind === 'none') {
    meta = 'no remote';
    empty = 'There is no remote to compare with.';
  } else {
    meta = unpushed.total ? `${unpushed.total} not on ${base}` : `all on ${base}`;
    if (unpushed.kind === 'upstream') empty = `Everything is pushed to ${base}.`;
    else if (unpushed.kind === 'remotes') empty = 'No upstream branch, but every commit is on a remote branch.';
    else empty = `No remote. Every commit is in ${base}.`;
  }
  if (info.behind) meta += ` · ${info.behind} behind`;
  return { unpushed, meta, empty, commits: unpushed.commits || [] };
}

/** The unpushed commits that are listed, and how many there are when not all of them are. */
function commitListHtml(commits: readonly WtCommit[], { truncated, total }: WtUnpushed): string {
  const rows = commits.map(wtCommitRowHtml).join('');
  const more = truncated ? `<div class="add-project-hint wt-hint">The latest ${commits.length} of ${total} are listed.</div>` : '';
  return `<div class="wt-ch-list">${rows}</div>${more}`;
}

export function wtCommitsSectionHtml(info: WtChangesInfo): string {
  const { unpushed, meta, empty, commits } = wtCommitsSectionParts(info);
  const list = commits.length ? commitListHtml(commits, unpushed) : `<div class="wt-ch-empty">${escapeHtml(empty)}</div>`;
  return `
    <section class="wt-ch-section">
      <div class="wt-ch-head"><span class="wt-ch-title">Unpushed commits</span><span class="wt-ch-meta">${escapeHtml(meta)}</span></div>
      ${list}
    </section>`;
}

/** The line naming the branch (or the detached head) of the panel. */
export function wtChangesWhere(info: WtChangesInfo): string {
  if (info.detached) return `detached at ${info.head}`;
  const head = info.head ? ` · ${info.head}` : '';
  return `${info.branch}${head}`;
}

export function wtChangesBodyHtml(info: WtChangesInfo): string {
  const verdict = wtChangesVerdict(info);
  const where = wtChangesWhere(info);
  return `
    <div class="wt-ch-where mono">${escapeHtml(where)}${info.lastCommit?.subject ? ` <span class="wt-ch-last">${escapeHtml(info.lastCommit.subject)}</span>` : ''}</div>
    <div class="wt-ch-verdict ${verdict.safe ? 'is-safe' : 'is-warn'}">${verdict.lines.map((line) => `<div>${escapeHtml(line)}</div>`).join('')}</div>
    ${wtChangesSectionHtml(info)}
    ${wtCommitsSectionHtml(info)}`;
}

/** A unified diff as lines, the Git tab's way when it is loaded. */
export function wtDiffHtml(diff: string | null | undefined): string {
  if (!diff) return '<div class="wt-ch-empty">No textual diff is available.</div>';
  if (pageHas.gitDiffLines) return `<pre class="git-diff">${pageDeps.gitDiffLines(diff)}</pre>`;
  return `<pre class="git-diff">${escapeHtml(diff)}</pre>`;
}

// --- The merged list and the settings text ---

export interface WtMergedItem {
  path: string;
  branch: string;
  eligible?: boolean;
  fresh?: boolean;
  reason?: string;
  /** How a branch that git's history does not show as merged is known to be, and the commit it was on. */
  mergedBy?: 'content' | 'pull-request';
  pullRequest?: number;
  head?: string;
}

export interface WtMergedResult {
  base: string;
  worktrees: WtMergedItem[];
  /** Why some proof is missing: GitHub was asked and did not answer. */
  note?: string;
}

/** Why a branch that git does not see as merged is in the list; '' for one that git sees. */
export function wtMergedHow(item: WtMergedItem, base: string): string {
  if (item.mergedBy === 'pull-request') return `merged by pull request #${item.pullRequest}`;
  return item.mergedBy ? `its changes are in ${base} already` : '';
}

/**
 * The merged worktrees as checkboxes. One that cannot go is disabled with the
 * reason. One with running sessions, or still at the base's tip (just made,
 * nothing done in it yet), can go but is not ticked for you.
 */
export function wtMergedListHtml(result: WtMergedResult, repo: WorktreeRepo, live: ReadonlyMap<string, readonly LiveSession[]> = new Map(), homeDir = ''): string {
  const note = result.note ? `<div class="add-project-hint">${escapeHtml(result.note)}</div>` : '';
  if (!result.worktrees.length) return `<div class="add-project-hint">No worktree has a branch merged into <span class="mono">${escapeHtml(result.base)}</span>.</div>${note}`;
  return `<div class="wt-merged-list">${result.worktrees
    .map((item, i) => {
      const running = (live.get(item.path) || []).length;
      const notes = [wtRowPath(item, repo, homeDir), wtMergedHow(item, result.base), item.reason, item.fresh ? 'no commits of its own yet' : '', running ? `${running} running` : ''].filter(Boolean);
      const ticked = item.eligible && !running && !item.fresh;
      return `
    <label class="wt-check${item.eligible ? '' : ' disabled'}" title="${wtAttr(item.path)}">
      <input type="checkbox" data-merged="${i}" ${ticked ? 'checked' : ''} ${item.eligible ? '' : 'disabled'}>
      <span><span class="mono">${escapeHtml(item.branch)}</span><span class="wt-check-help">${escapeHtml(notes.join(' · '))}</span></span>
    </label>`;
    })
    .join('')}</div>${note}`;
}

export function wtPatternsText(list: readonly string[] | null | undefined): string {
  return (list || []).join('\n');
}
