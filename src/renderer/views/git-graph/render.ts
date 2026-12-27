// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Pure rendering/formatting helpers for the Git Graph tab (was
// git-graph-render.js): SVG lane/edge/node markup, reference-label pill
// markup (including the combined local+remote pill's two independently
// clickable hit regions), date formatting, the stash/uncommitted
// pseudo-commit merge, and a defensive fallback layout.
//
// Nothing here touches window.api or persistent state: the view owns
// fetching/state, this module only turns data into markup/geometry. The
// page helpers it uses (escapeAttr, PICONS, computeGitGraphLayout) come
// through page-deps.ts, looked up when called.
import * as RepoSelection from '../../../../shared/src/repo-selection';
import type { GgLayoutEntry, GgPillOptions, GgRefEntry, GgRow, GgStash, GgUncommitted } from './types';

export type { GgPillOptions } from './types';

import { pageDeps } from './page-deps';
import { gitGraphSvg } from './graph-svg';
import type { GgSvgOptions } from './graph-svg';
import { present } from '../../../common/present';
import { formatRelative } from '../pull-requests/commits-checks-helpers';

type Escape = (value: unknown) => string;
/** The page's escapeAttr, looked up when the markup is built. */
function attrEscaper(): Escape {
  return pageDeps.escapeAttr;
}

// Lanes 1-4 reuse Axiboard's existing semantic palette (green/blue-violet/
// amber/red, same hues as the read-only Git tab) for visual continuity; lanes
// 5-12 are original additions chosen to stay distinguishable on a dark background
// rather than a straight copy of any other tool's palette.
export const GG_DEFAULT_PALETTE = ['#74cf86', '#8992dc', '#e0aa63', '#df7180', '#5fb3d9', '#c77dd4', '#d9c15f', '#5fd9c0', '#d98f5f', '#8fd95f', '#b58fe8', '#e85f8f'];

export { GG_LANE_WIDTH, GG_ROW_HEIGHT, GG_UNCOMMITTED_COLOR, gitGraphEdgePath, gitGraphNodeCircle } from './graph-svg';

// Palette entries can come from the user's own "Lane colours" preference
// (free text, not format-checked), and every caller drops the result straight
// into an SVG fill/stroke attribute string, so escape here once rather than
// at each call site.
export function gitGraphPaletteColor(palette: readonly string[] | null | undefined, index: number): string {
  const list = palette && palette.length ? palette : GG_DEFAULT_PALETTE;
  return pageDeps.escapeAttr(list[((index % list.length) + list.length) % list.length]);
}

// --- Date formatting ---

export function gitGraphPad2(n: number): string {
  return String(n).padStart(2, '0');
}

const GG_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const gitGraphFormatRelative = formatRelative;

type DateValue = string | number | Date | null | undefined;

/** `new Date(value)`, which reads null as the epoch and undefined as no date. */
const dateOf = (value: DateValue): Date => new Date(value === undefined ? NaN : (value ?? 0));

/** format: 'date-time'|'date-only'|'iso'|'iso-date-only'|'relative'. */
export function gitGraphFormatDate(isoValue: DateValue, format = 'date-time', now: Date = new Date()): string {
  const date = dateOf(isoValue);
  if (Number.isNaN(date.getTime())) return '';
  if (format === 'relative') return gitGraphFormatRelative(date, now);
  const y = date.getFullYear();
  const mo = GG_MONTHS[date.getMonth()];
  const d = date.getDate();
  const hh = gitGraphPad2(date.getHours());
  const mm = gitGraphPad2(date.getMinutes());
  if (format === 'date-only') return `${d} ${mo} ${y}`;
  if (format === 'iso-date-only') return `${y}-${gitGraphPad2(date.getMonth() + 1)}-${gitGraphPad2(d)}`;
  if (format === 'iso') return `${y}-${gitGraphPad2(date.getMonth() + 1)}-${gitGraphPad2(d)} ${hh}:${mm}`;
  return `${d} ${mo} ${y} ${hh}:${mm}`;
}

/** Full localized string used in the Commit Details panel. */
export function gitGraphFormatFullDate(isoValue: DateValue): string {
  const date = dateOf(isoValue);
  if (Number.isNaN(date.getTime())) return '';
  return date.toString();
}

// --- Stash / Uncommitted pseudo-commit synthesis ---

const time = (value: string | undefined): number => new Date(value || 0).getTime();

/** Each stash as a single-parent pseudo-commit rooted at its own base commit. */
function stashPseudoCommits(stashes: readonly GgStash[]): (GgRow & { parents: string[] })[] {
  const stashRows: (GgRow & { parents: string[] })[] = [];
  for (const stash of stashes) {
    stashRows.push({
      hash: stash.hash,
      shortHash: (stash.hash || '').slice(0, 8),
      parents: stash.baseCommitHash ? [stash.baseCommitHash] : [],
      authorName: '',
      authorEmail: '',
      authorDate: stash.date,
      committerName: '',
      committerEmail: '',
      commitDate: stash.date,
      subject: stash.message || '',
      isHead: false,
      refs: { heads: [], remotes: [], tags: [] },
      kind: 'stash',
      stashIndex: stash.index,
      ...(typeof stash.ref === 'string' && { stashRef: stash.ref }),
    });
  }
  return stashRows;
}

/**
 * A stash goes where its date falls, but never below the commit it was taken
 * from; one whose base commit isn't loaded yet waits for Load More rather
 * than hanging a line off the bottom of the graph.
 */
function placeStashes(list: GgRow[], stashRows: (GgRow & { parents: string[] })[]): void {
  stashRows.sort((a, b) => time(a.commitDate) - time(b.commitDate));
  for (const stash of stashRows) {
    const base = stash.parents[0] ? list.findIndex((c) => c.hash === stash.parents[0]) : -1;
    if (base === -1) continue;
    const at0 = time(stash.commitDate);
    let at = list.findIndex((c) => time(c.commitDate || c.authorDate) < at0);
    if (at === -1 || at > base) at = base;
    list.splice(at, 0, stash);
  }
}

function uncommittedRow(uncommitted: GgUncommitted, headHash: string | null | undefined): GgRow {
  return {
    hash: '#uncommitted',
    shortHash: '',
    parents: headHash ? [headHash] : [],
    authorName: '*',
    authorEmail: '',
    authorDate: new Date().toISOString(),
    committerName: '*',
    committerEmail: '',
    commitDate: new Date().toISOString(),
    subject: `Uncommitted Changes (${uncommitted.changeCount || 0})`,
    isHead: false,
    refs: { heads: [], remotes: [], tags: [] },
    kind: 'uncommitted',
    changeCount: uncommitted.changeCount || 0,
  };
}

/**
 * Merges Stash[] and an optional Uncommitted entry into the ordered Commit[]
 * the layout algorithm consumes: each stash becomes a single-parent
 * pseudo-commit rooted at its own base commit; Uncommitted (when present) is
 * always the top-most row regardless of date. Returns a new array; does not
 * mutate its inputs.
 */
export function gitGraphBuildLayoutInput(commits: readonly GgRow[] | null | undefined, stashes: readonly GgStash[] | null | undefined, uncommitted: GgUncommitted | null | undefined, headHash: string | null | undefined): GgRow[] {
  // Keep git's order: it already lists every child before its parents. Re-sorting
  // by date would put a rebased commit (old author date) above its own child.
  const list: GgRow[] = (commits || []).map((c) => ({ ...c, kind: c.kind || 'commit' }));
  placeStashes(list, stashPseudoCommits(stashes || []));
  if (uncommitted) list.unshift(uncommittedRow(uncommitted, headHash));
  return list;
}

// --- Several repositories in one history ---
//
// With more than one repository selected, the History merges their commits
// into one table. A hash alone is no longer a row's identity (the same
// repository can be attached twice, and every repository has its own
// Uncommitted Changes), so each row's hash becomes "<tag>:<hash>", where the tag
// ("r0", "r1", …) is the repository's position among the History's tabs; the
// plain hash stays on the row as `sha`, with `repoPath`. A single repository
// keeps the plain hashes: gitGraphSplitKey gives {tag: null} for them.

export function gitGraphRepoKey(tag: string, sha: string | undefined): string {
  return `${tag}:${sha}`;
}

/** { tag, sha } of a row key; a plain hash (one repository shown) has no tag. */
export function gitGraphSplitKey<K>(key: K): { tag: string | null; sha: string | K } {
  const match = /^(r\d+):([\s\S]*)$/.exec(String(key == null ? '' : key));
  return match ? { tag: match[1], sha: match[2] } : { tag: null, sha: key };
}

/** The hash git knows, from a row key or a plain hash. */
export function gitGraphPlainHash<K>(key: K): string | K {
  return gitGraphSplitKey(key).sha;
}

/** The rows of one repository with their hashes and parents (Uncommitted and stashes too) made keys. */
export function gitGraphNamespaceRows(rows: readonly GgRow[] | null | undefined, tag: string, path: string): GgRow[] {
  return (rows || []).map((row) => ({
    ...row,
    hash: gitGraphRepoKey(tag, row.hash),
    parents: (row.parents || []).map((parent) => gitGraphRepoKey(tag, parent)),
    sha: row.hash,
    repoPath: path,
    repoTag: tag,
  }));
}

/** How new a row is, to put repositories' rows in order: Uncommitted Changes always on top, otherwise the date the order goes by. */
export function gitGraphRowRank(row: GgRow | null | undefined, order: string): number {
  if (row && row.kind === 'uncommitted') return Infinity;
  const r = present(row, 'row');
  const value = order === 'author-date' ? r.authorDate || r.commitDate : r.commitDate || r.authorDate;
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : -Infinity;
}

export interface GgMergeSlice {
  tag: string | null;
  path: string;
  rawCommits?: GgRow[];
  stashes?: GgStash[];
  uncommitted?: GgUncommitted | null;
  headHash?: string | null;
  hasMore?: boolean;
  [key: string]: unknown;
}

/**
 * The rows of several repositories as one list. `slices`: [{ tag, path,
 * rawCommits, stashes, uncommitted, headHash, hasMore }] in the order of the
 * tabs. Each repository's rows keep their own order; the lists are merged by
 * date (RepoSelection.mergeRepoLists), stopping where a repository with more
 * to load runs out. Returns { rows, held, hasMore, lists }: `held` is how many
 * rows of each tag wait below that point, and `lists` what repoPagePlan needs.
 */
export function gitGraphMergeSlices(
  slices: readonly GgMergeSlice[] | null | undefined,
  order: string,
): {
  rows: GgRow[];
  held: Record<string, number>;
  hasMore: boolean;
  lists: { key: string; hasMore: boolean }[];
} {
  const lists = (slices || []).map((slice) => ({
    key: String(slice.tag),
    items: gitGraphNamespaceRows(gitGraphBuildLayoutInput(slice.rawCommits, slice.stashes, slice.uncommitted, slice.headHash), String(slice.tag), slice.path),
    hasMore: !!slice.hasMore,
  }));
  const result = RepoSelection.mergeRepoLists(lists, (item) => gitGraphRowRank(item, order));
  return {
    rows: result.merged.map((entry) => entry.item),
    held: result.held,
    hasMore: result.hasMore,
    lists: lists.map((list) => ({ key: list.key, hasMore: list.hasMore })),
  };
}

// --- Layout-function resolution ---
//
// The page's computeGitGraphLayout (shared's git-graph-layout,
// published on the page by the islands bundle) is the real lane/edge
// assignment algorithm, so `gitGraphResolveLayoutFn` resolves to it in every
// real paint. The fallback below only matters for a test or tool that runs
// this module without it: it places every row in lane 0 with no edges (a
// flat, un-branched column) rather than reimplementing the real algorithm a
// second time.

export function gitGraphFallbackLayout(commits: readonly { hash: string }[] | null | undefined): GgLayoutEntry[] {
  return (commits || []).map((commit, index) => ({ hash: commit.hash, lane: 0, colorIndex: 0, edges: [], row: index }));
}

export type GgLayoutFn = { layout(rows: GgRow[], order?: string, options?: { firstParentOnly?: boolean }): GgLayoutEntry[] }['layout'];

/** The page's layout function (shared's), which the tests may replace. */
export function gitGraphResolveLayoutFn(): GgLayoutFn {
  return pageDeps.computeGitGraphLayout();
}

// --- Graph SVG rendering ---

/**
 * `rows` = the merged Commit[] in render order (index 0 = newest/top).
 * `laneAssignments` = parallel array from the layout function.
 */
export function gitGraphRenderGraphSvg(rows: readonly GgRow[], laneAssignments: readonly GgLayoutEntry[], opts: GgSvgOptions = {}): string {
  return gitGraphSvg(rows, laneAssignments, opts, (colorIndex) => gitGraphPaletteColor(opts.palette, colorIndex));
}

// --- Reference-label pills ---

type IconFn = (size?: number) => string;
const isIcon = (entry: unknown): entry is IconFn => typeof entry === 'function';

/**
 * An icon's markup: projects-view.js's PICONS when it has one by that name,
 * else the few this tab brings itself.
 */
export function gitGraphIcon(name: string, size?: number): string {
  const picons: Record<string, unknown> = pageDeps.PICONS();
  if (isIcon(picons[name])) return picons[name](size);
  const icon = GG_FALLBACK_ICONS[name];
  return typeof icon === 'function' ? icon(size || 14) : icon || '';
}

export function gitGraphLineIcon(paths: string): IconFn {
  return (size) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
}

const GG_FALLBACK_ICONS: Record<string, IconFn | string> = {
  // The History's checkboxes and its Compare.
  selectAll: gitGraphLineIcon('<path d="M18 6 7 17l-5-5"/><path d="m22 10-7.5 7.5L13 16"/>'),
  selectNone: gitGraphLineIcon('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>'),
  more: (s = 14) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>`,
  compare: gitGraphLineIcon('<circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M13 6h3a2 2 0 0 1 2 2v7"/><path d="M11 18H8a2 2 0 0 1-2-2V9"/>'),
  popOut: gitGraphLineIcon('<path d="M14 3h7v7"/><path d="M21 3l-9 9"/><path d="M19 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5"/>'),
  // A file open in a record, expanded over the window.
  maximize: gitGraphLineIcon('<path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="M21 3l-7 7"/><path d="M3 21l7-7"/>'),
  // The Uncommitted Changes back among the commits.
  restore: gitGraphLineIcon('<path d="M4 14h6v6"/><path d="M20 10h-6V4"/><path d="M14 10l7-7"/><path d="M3 21l7-7"/>'),
  branch: '<svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3v12"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/></svg>',
  tag: '<svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42Z"/><circle cx="7.5" cy="7.5" r="1.5"/></svg>',
};

type RefName = string | null | undefined;

export function gitGraphRefName(entry: GgRefEntry): RefName {
  return typeof entry === 'string' ? entry : entry && entry.name;
}

/**
 * `commit.refs.heads`/`.tags` come back from git-graph-service.js as plain
 * name strings (only `.remotes` entries are `{remote, name}` objects): this
 * function accepts either shape defensively, but the real payload is strings.
 * `opts.headBranchName` (the checked-out branch's name, from the top-level
 * RefSet's `heads[].isHead`, not carried per-commit) is what decides which
 * local-branch pill on a HEAD commit gets the HEAD emphasis.
 */
export function gitGraphRenderRefPills(commit: GgRow, opts: GgPillOptions = {}): string {
  const combine = opts.combineLocalAndRemote !== false;
  const refs = commit.refs || { heads: [], remotes: [], tags: [] };
  const remotes = refs.remotes || [];
  const pills: string[] = [];
  const usedRemotes = new Set<string>();
  const eh = attrEscaper();

  for (const headEntry of refs.heads || []) {
    const name = gitGraphRefName(headEntry);
    if (!name) continue;
    const isHead = !!commit.isHead && (opts.headBranchName ? name === opts.headBranchName : true);
    const matchingRemote = combine ? remotes.find((r) => r.name === name && !usedRemotes.has(`${r.remote}/${r.name}`)) : null;
    let html = `<span class="gg-pill gg-pill-local${isHead ? ' gg-pill-head' : ''}" data-gg-kind="branch" data-gg-ref-name="${eh(name)}" data-gg-hash="${eh(commit.hash)}"${matchingRemote ? ` data-gg-ref-type="local"` : ''} title="${eh(name)}">${gitGraphIcon('branch', 9)}<span>${eh(name)}</span></span>`;
    if (matchingRemote) {
      usedRemotes.add(`${matchingRemote.remote}/${matchingRemote.name}`);
      html += `<span class="gg-pill gg-pill-remote gg-pill-combined" data-gg-kind="remote-branch" data-gg-ref-name="${eh(matchingRemote.name)}" data-gg-remote="${eh(matchingRemote.remote)}" data-gg-ref-type="remote" data-gg-hash="${eh(commit.hash)}" title="${eh(matchingRemote.remote)}/${eh(matchingRemote.name)}"><span>${eh(matchingRemote.remote)}</span></span>`;
    }
    pills.push(html);
  }

  for (const remote of remotes) {
    const key = `${remote.remote}/${remote.name}`;
    if (usedRemotes.has(key)) continue;
    pills.push(`<span class="gg-pill gg-pill-remote" data-gg-kind="remote-branch" data-gg-ref-name="${eh(remote.name)}" data-gg-remote="${eh(remote.remote)}" data-gg-hash="${eh(commit.hash)}" title="${eh(remote.remote)}/${eh(remote.name)}"><span>${eh(remote.remote)}/${eh(remote.name)}</span></span>`);
  }

  for (const tagEntry of refs.tags || []) {
    const name = gitGraphRefName(tagEntry);
    if (!name) continue;
    pills.push(`<span class="gg-pill gg-pill-tag" data-gg-kind="tag" data-gg-ref-name="${eh(name)}" data-gg-hash="${eh(commit.hash)}" title="${eh(name)}">${gitGraphIcon('tag', 9)}<span>${eh(name)}</span></span>`);
  }

  return pills.join('');
}

// --- Row muting / selection classes ---

export function gitGraphRowClasses(row: GgRow, opts: { muteMergeCommits?: boolean; muteNonAncestors?: boolean } = {}): string {
  const classes = ['gg-row'];
  const isMerge = (row.parents || []).length > 1;
  if (opts.muteMergeCommits !== false && isMerge && row.kind !== 'stash' && row.kind !== 'uncommitted') classes.push('gg-muted');
  if (opts.muteNonAncestors && row.isAncestorOfHead === false) classes.push('gg-muted');
  if (row.kind === 'stash') classes.push('gg-row-stash');
  if (row.kind === 'uncommitted') classes.push('gg-row-uncommitted');
  if (row.selected) classes.push('gg-row-selected');
  if (row.compareSelected) classes.push('gg-row-compare-selected');
  return classes.join(' ');
}

// --- Commit-details file list ---

export function gitGraphDiffStatHtml(file: { insertions?: number; deletions?: number; [key: string]: unknown }): string {
  const parts: string[] = [];
  if (file.insertions) parts.push(`<span class="gg-diffstat-add">+${file.insertions}</span>`);
  if (file.deletions) parts.push(`<span class="gg-diffstat-del">-${file.deletions}</span>`);
  return parts.length ? `<span class="gg-diffstat">${parts.join(' ')}</span>` : '';
}

const GG_STATUS_BADGE: Record<string, string> = { added: 'A', modified: 'M', deleted: 'D', renamed: 'R', untracked: 'U', conflicted: '!' };

export function gitGraphAccessibilityBadge(status: string): string {
  return GG_STATUS_BADGE[status] || 'M';
}

// Same mapping under the read-only tab's original name: kept as an alias
// rather than a second copy so the two names can never drift apart.
export const gitGraphStatusBadge = gitGraphAccessibilityBadge;

// --- Author avatars ---
//
// This module only turns an already-resolved avatar URL (or its absence) into
// markup: fetching the URL itself (window.api.getGitGraphAvatarUrl) and
// caching it per email is the view's job. `data-gg-avatar-email` is always
// present, on both the placeholder and the resolved <img>, so a caller can
// look an element back up by email once its fetch settles and swap it in
// place without a full re-render.

export function gitGraphAvatarHtml(email: string | null | undefined, url: string | null | undefined, opts: { size?: number } = {}): string {
  const size = opts.size || 16;
  const eh = attrEscaper();
  const key = eh((email || '').trim().toLowerCase());
  if (url) return `<img class="gg-avatar" data-gg-avatar-email="${key}" src="${eh(url)}" width="${size}" height="${size}" alt="">`;
  const initial = (email || '?').trim().charAt(0).toUpperCase() || '?';
  return `<span class="gg-avatar gg-avatar-placeholder" data-gg-avatar-email="${key}" style="width:${size}px;height:${size}px;line-height:${size}px;font-size:${Math.max(8, size - 6)}px">${eh(initial)}</span>`;
}

// --- Commit signature status ---
//
// `signature.status` is git's own single-letter `%G?` code; bucketed into
// three visual states since several of git's codes mean shades of the same
// thing to a user glancing at a badge (e.g. both "good" and "good, unknown
// validity" read as "good enough to show green").

export function gitGraphSignatureStatusBucket(status: string): 'good' | 'bad' | 'unknown' | 'none' {
  if (status === 'G' || status === 'U') return 'good';
  if (status === 'B' || status === 'X' || status === 'Y' || status === 'R') return 'bad';
  if (status === 'E') return 'unknown'; // signed, but couldn't be verified (e.g. missing public key)
  return 'none'; // 'N' (no signature at all) and anything unrecognised
}

const GG_SIGNATURE_LABELS = { good: 'Good signature', bad: 'Bad signature', unknown: 'Signature status could not be checked' };

export function gitGraphSignatureBadgeHtml(signature: { status?: string; signer?: string; [key: string]: unknown } | null | undefined): string {
  if (!signature || !signature.status) return '';
  const bucket = gitGraphSignatureStatusBucket(signature.status);
  if (bucket === 'none') return '';
  const eh = attrEscaper();
  const label = GG_SIGNATURE_LABELS[bucket];
  const detail = signature.signer ? `${label} from ${signature.signer}` : label;
  return `<span class="gg-signature-badge gg-signature-${bucket}" title="${eh(detail)}">●</span>`;
}

// --- Minimal inline Markdown ---
//
// Runs only on text that has *already* been through escapeHtml, so the
// regexes below can never introduce a new tag boundary from user content:
// they only ever wrap already-inert text in <strong>/<em>/<code>. Limited
// to the four constructs the setting's own description promises (bold,
// italic, bold+italic, inline code); nothing recursive or block-level.

export function gitGraphRenderMarkdownInline(escapedText: string): string {
  return escapedText
    .replace(/\*\*\*([^*\n]+)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(?<![*\w])\*([^*\n]+)\*(?!\w)/g, '<em>$1</em>')
    .replace(/`([^`\n]+)`/g, '<code>$1</code>');
}

// --- File-status glyph ---
//
// What the commit-details file list renders before each file: the status
// letter (A/M/D/R/U, coloured by status), always, as the Changes view does.

export function gitGraphFileStatusGlyph(status: string): string {
  return gitGraphAccessibilityBadge(status);
}

// The commit-details file tree itself is built by buildGitChangeTree/
// gitTreeRows (the Git workspace's helpers): the view reuses those rather
// than a second tree implementation here.

/** A commit's body as HTML: escaped, its Markdown marks when asked, its line ends and its addresses as links. */
export function gitGraphLinkifyBody(body: string, markdownEnabled?: boolean): string {
  let escaped: string = pageDeps.escapeHtml(body);
  if (markdownEnabled) escaped = gitGraphRenderMarkdownInline(escaped);
  return (
    escaped
      .replace(/\n/g, '<br>')
      // Excludes '"'/"'" from the match itself (on top of the '<' escapeHtml
      // already turned into an entity): a commit body is attacker-controlled
      // text, and without this a quote character could close the href
      // attribute early and start a new, live one (e.g. an onmouseover=...)
      // right where the match ends. The matched text has already been through
      // escapeHtml above, so once quotes can't appear in it, it's already
      // fully safe to drop straight into this attribute.
      .replace(/https?:\/\/[^\s<>"']+/g, (url) => `<a class="gg-link" data-gg-kind="link" href="${url}" target="_blank" rel="noopener">${url}</a>`)
  );
}
