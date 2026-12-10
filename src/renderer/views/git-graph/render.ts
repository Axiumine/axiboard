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
import type { GgLayoutEntry, GgRefs, GgRow } from './types';

import { pageDeps } from './page-deps';

type Escape = (value: unknown) => string;
/** The page's escapeAttr, looked up when the markup is built. */
function attrEscaper(): Escape {
  return pageDeps.escapeAttr;
}

// Lanes 1-4 reuse Axiboard's existing semantic palette (green/blue-violet/
// amber/red, same hues as the read-only Git tab) for visual continuity; lanes
// 5-12 are original additions chosen to stay distinguishable on a dark background
// rather than a straight copy of any other tool's palette.
export const GG_DEFAULT_PALETTE = [
  '#74cf86', '#8992dc', '#e0aa63', '#df7180',
  '#5fb3d9', '#c77dd4', '#d9c15f', '#5fd9c0',
  '#d98f5f', '#8fd95f', '#b58fe8', '#e85f8f',
];

export const GG_ROW_HEIGHT = 28;
export const GG_LANE_WIDTH = 16;
const GG_NODE_RADIUS = 4.5;
// The Uncommitted Changes node and its line: grey, never a lane colour.
export const GG_UNCOMMITTED_COLOR = '#808094';

// Palette entries can come from the user's own "Lane colours" preference
// (free text, not format-checked), and every caller drops the result straight
// into an SVG fill/stroke attribute string, so escape here once rather than
// at each call site.
export function gitGraphPaletteColor(palette: readonly string[] | null | undefined, index: number): string {
  const list = (palette && palette.length) ? palette : GG_DEFAULT_PALETTE;
  return pageDeps.escapeAttr(list[((index % list.length) + list.length) % list.length]);
}

// --- Date formatting ---

export function gitGraphPad2(n: number): string { return String(n).padStart(2, '0'); }

const GG_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function gitGraphFormatRelative(date: Date, now: Date = new Date()): string {
  const diffMs = now.getTime() - date.getTime();
  const abs = Math.abs(diffMs);
  const mins = Math.round(abs / 60000);
  const hours = Math.round(abs / 3600000);
  const days = Math.round(abs / 86400000);
  const suffix = diffMs >= 0 ? 'ago' : 'from now';
  if (abs < 45000) return 'just now';
  if (mins < 60) return `${mins} minute${mins === 1 ? '' : 's'} ${suffix}`;
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ${suffix}`;
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ${suffix}`;
  const months = Math.round(days / 30.4);
  if (months < 12) return `${months} month${months === 1 ? '' : 's'} ${suffix}`;
  const years = Math.round(days / 365);
  return `${years} year${years === 1 ? '' : 's'} ${suffix}`;
}

/** format: 'date-time'|'date-only'|'iso'|'iso-date-only'|'relative'. */
export function gitGraphFormatDate(isoValue: string | number | Date | null | undefined, format = 'date-time', now: Date = new Date()): string {
  const date = new Date(isoValue as string);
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
export function gitGraphFormatFullDate(isoValue: string | number | Date | null | undefined): string {
  const date = new Date(isoValue as string);
  if (Number.isNaN(date.getTime())) return '';
  return date.toString();
}

// --- Stash / Uncommitted pseudo-commit synthesis ---

export interface GgStash {
  hash?: string;
  baseCommitHash?: string;
  date?: string;
  message?: string;
  index?: number;
  [key: string]: unknown;
}

export interface GgUncommitted {
  changeCount?: number;
  [key: string]: unknown;
}

const time = (value: unknown): number => new Date((value || 0) as string).getTime();

/**
 * Merges Stash[] and an optional Uncommitted entry into the ordered Commit[]
 * the layout algorithm consumes: each stash becomes a single-parent
 * pseudo-commit rooted at its own base commit; Uncommitted (when present) is
 * always the top-most row regardless of date. Returns a new array; does not
 * mutate its inputs.
 */
export function gitGraphBuildLayoutInput(
  commits: readonly GgRow[] | null | undefined,
  stashes: readonly GgStash[] | null | undefined,
  uncommitted: GgUncommitted | null | undefined,
  headHash: string | null | undefined,
): GgRow[] {
  // Keep git's order: it already lists every child before its parents. Re-sorting
  // by date would put a rebased commit (old author date) above its own child.
  const list: GgRow[] = (commits || []).map(c => ({ ...c, kind: c.kind || 'commit' }));
  const stashRows: (GgRow & { parents: string[] })[] = [];
  for (const stash of (stashes || [])) {
    stashRows.push({
      hash: stash.hash as string,
      shortHash: (stash.hash || '').slice(0, 8),
      parents: stash.baseCommitHash ? [stash.baseCommitHash] : [],
      authorName: '', authorEmail: '', authorDate: stash.date,
      committerName: '', committerEmail: '', commitDate: stash.date,
      subject: stash.message || '',
      isHead: false,
      refs: { heads: [], remotes: [], tags: [] },
      kind: 'stash',
      stashIndex: stash.index,
    });
  }
  // A stash goes where its date falls, but never below the commit it was taken
  // from; one whose base commit isn't loaded yet waits for Load More rather
  // than hanging a line off the bottom of the graph.
  stashRows.sort((a, b) => time(a.commitDate) - time(b.commitDate));
  for (const stash of stashRows) {
    const base = stash.parents[0] ? list.findIndex(c => c.hash === stash.parents[0]) : -1;
    if (base === -1) continue;
    const at0 = time(stash.commitDate);
    let at = list.findIndex(c => time(c.commitDate || c.authorDate) < at0);
    if (at === -1 || at > base) at = base;
    list.splice(at, 0, stash);
  }
  if (uncommitted) {
    list.unshift({
      hash: '#uncommitted',
      shortHash: '',
      parents: headHash ? [headHash] : [],
      authorName: '*', authorEmail: '', authorDate: new Date().toISOString(),
      committerName: '*', committerEmail: '', commitDate: new Date().toISOString(),
      subject: `Uncommitted Changes (${uncommitted.changeCount || 0})`,
      isHead: false,
      refs: { heads: [], remotes: [], tags: [] },
      kind: 'uncommitted',
      changeCount: uncommitted.changeCount || 0,
    });
  }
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

export function gitGraphRepoKey(tag: string, sha: string): string {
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
  return (rows || []).map(row => ({
    ...row,
    hash: gitGraphRepoKey(tag, row.hash),
    parents: (row.parents || []).map(parent => gitGraphRepoKey(tag, parent)),
    sha: row.hash,
    repoPath: path,
    repoTag: tag,
  }));
}

/** How new a row is, to put repositories' rows in order: Uncommitted Changes always on top, otherwise the date the order goes by. */
export function gitGraphRowRank(row: GgRow | null | undefined, order: string): number {
  if (row && row.kind === 'uncommitted') return Infinity;
  const r = row as GgRow;
  const value = order === 'author-date' ? (r.authorDate || r.commitDate) : (r.commitDate || r.authorDate);
  const parsed = Date.parse(value as string);
  return Number.isFinite(parsed) ? parsed : -Infinity;
}

export interface GgMergeSlice {
  tag: string;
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
export function gitGraphMergeSlices(slices: readonly GgMergeSlice[] | null | undefined, order: string): {
  rows: GgRow[]; held: Record<string, number>; hasMore: boolean; lists: { key: string; hasMore: boolean }[];
} {
  const lists = (slices || []).map(slice => ({
    key: slice.tag,
    items: gitGraphNamespaceRows(gitGraphBuildLayoutInput(slice.rawCommits, slice.stashes, slice.uncommitted, slice.headHash), slice.tag, slice.path),
    hasMore: !!slice.hasMore,
  }));
  const result = RepoSelection.mergeRepoLists(lists, item => gitGraphRowRank(item, order));
  return {
    rows: result.merged.map(entry => entry.item),
    held: result.held,
    hasMore: result.hasMore,
    lists: lists.map(list => ({ key: list.key, hasMore: list.hasMore })),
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

export type GgLayoutFn = (rows: unknown, order?: unknown, options?: unknown) => GgLayoutEntry[];

/** The page's layout function (shared's), which the tests may replace. */
export function gitGraphResolveLayoutFn(): GgLayoutFn {
  return pageDeps.computeGitGraphLayout() as unknown as GgLayoutFn;
}

// --- Graph SVG rendering ---

interface GgSvgEdge {
  parentHash?: string;
  toLane: number;
  viaLane?: number | null;
  [key: string]: unknown;
}

export interface GgSvgOptions {
  style?: string;
  palette?: readonly string[] | null;
  uncommittedChangesStyle?: string;
  rowHeight?: number;
  laneWidth?: number;
  rowY?: number[] | null;
  height?: number;
  bendHeight?: number;
}

interface GgRoute { via: number; top: number; bottom: number }

/**
 * `rows` = the merged Commit[] in render order (index 0 = newest/top).
 * `laneAssignments` = parallel array from the layout function.
 */
export function gitGraphRenderGraphSvg(rows: readonly GgRow[], laneAssignments: readonly GgLayoutEntry[], opts: GgSvgOptions = {}): string {
  const style = opts.style === 'angular' ? 'angular' : 'rounded';
  const palette = opts.palette;
  const uncommittedStyle = opts.uncommittedChangesStyle || 'openAtUncommitted';
  const rowHeight = opts.rowHeight || GG_ROW_HEIGHT;
  const laneWidth = opts.laneWidth || GG_LANE_WIDTH;
  const byHash = new Map(rows.map((r, i) => [r.hash, i]));
  const maxLane = laneAssignments.reduce((m, a) => Math.max(m, a.lane), 0);
  const width = (maxLane + 1) * laneWidth + laneWidth;
  // opts.rowY carries each table row's measured centre, so nodes stay on their
  // rows even when rows differ in height or commit details open inline.
  const rowY = Array.isArray(opts.rowY) && opts.rowY.length === rows.length ? opts.rowY : null;
  const yOf = (i: number): number => (rowY ? rowY[i] : rowHeight / 2 + i * rowHeight);
  const height = rowY && opts.height ? opts.height : rows.length * rowHeight;
  // A table row's own height: measured rows are taller than rowHeight.
  const bendHeight = opts.bendHeight || rowHeight;
  const paths: string[] = [];
  const nodes: string[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const assignment = laneAssignments[i] || { lane: 0, colorIndex: 0, edges: [] };
    const cx = laneWidth / 2 + assignment.lane * laneWidth;
    const cy = yOf(i);
    // Uncommitted Changes are not a commit yet: their node and the line down
    // to the checked-out commit are grey, not a branch colour.
    const color = row.kind === 'uncommitted' ? GG_UNCOMMITTED_COLOR : gitGraphPaletteColor(palette, assignment.colorIndex || 0);

    for (const edge of (assignment.edges || []) as GgSvgEdge[]) {
      // An edge bends into its own lane on the first row, runs straight down,
      // and only bends again on the last row if its parent sits in another lane.
      // A parent that isn't loaded yet keeps the lane running off the bottom.
      // Across an inline Commit Details panel a bend still takes one row's
      // height, as everywhere else, and the line runs straight beside the panel.
      const via = laneWidth / 2 + (edge.viaLane != null ? edge.viaLane : edge.toLane) * laneWidth;
      const targetRow = byHash.get(edge.parentHash as string);
      const loaded = targetRow !== undefined;
      const tx = loaded ? laneWidth / 2 + edge.toLane * laneWidth : via;
      const ty = loaded ? yOf(targetRow) : height + rowHeight / 2;
      const endRow = loaded ? targetRow : rows.length;
      const span = endRow - i;
      const top = Math.min(span > 1 ? yOf(i + 1) : ty, cy + bendHeight);
      const bottom = loaded ? Math.max(top, span > 1 ? yOf(targetRow - 1) : top, ty - bendHeight) : height;
      const route = span > 1 || ty - cy > bendHeight * 1.5 ? { via, top, bottom } : null;
      paths.push(gitGraphEdgePath(cx, cy, tx, ty, color, style, route));
    }

    let nodeMarkup;
    if (row.kind === 'uncommitted') {
      const hollow = uncommittedStyle === 'openAtUncommitted';
      nodeMarkup = gitGraphNodeCircle(cx, cy, color, { hollow, dashed: false, kind: 'uncommitted' });
    } else if (row.kind === 'stash') {
      nodeMarkup = gitGraphNodeCircle(cx, cy, color, { hollow: false, diamond: true, kind: 'stash' });
    } else if (row.isHead) {
      nodeMarkup = gitGraphNodeCircle(cx, cy, color, { hollow: true, kind: 'head' });
    } else {
      nodeMarkup = gitGraphNodeCircle(cx, cy, color, { hollow: false, kind: (row.parents || []).length > 1 ? 'merge' : 'normal' });
    }
    nodes.push(nodeMarkup);
  }

  return `<svg class="gg-graph-svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" data-gg-lane-width="${laneWidth}" data-gg-row-height="${rowHeight}"><g class="gg-edges">${paths.join('')}</g><g class="gg-nodes">${nodes.join('')}</g></svg>`;
}

export function gitGraphEdgePath(x1: number, y1: number, x2: number, y2: number, color: string, style: string, route: GgRoute | null): string {
  if (route) {
    const bend = (xa: number, ya: number, xb: number, yb: number): string => {
      if (xa === xb) return ` L${xb} ${yb}`;
      const midY = (ya + yb) / 2;
      return style === 'angular' ? ` L${xa} ${midY} L${xb} ${midY} L${xb} ${yb}` : ` C${xa} ${midY}, ${xb} ${midY}, ${xb} ${yb}`;
    };
    const { top, bottom } = route;
    const d = `M${x1} ${y1}` + bend(x1, y1, route.via, top) + (bottom > top ? ` L${route.via} ${bottom}` : '') + bend(route.via, bottom, x2, y2);
    return `<path d="${d}" fill="none" stroke="${color}" stroke-width="1.6" class="gg-edge gg-edge-${style}"/>`;
  }
  let d;
  if (x1 === x2) {
    d = `M${x1} ${y1} L${x2} ${y2}`;
  } else if (style === 'angular') {
    const midY = (y1 + y2) / 2;
    d = `M${x1} ${y1} L${x1} ${midY} L${x2} ${midY} L${x2} ${y2}`;
  } else {
    const c1y = y1 + (y2 - y1) * 0.5;
    const c2y = y1 + (y2 - y1) * 0.5;
    d = `M${x1} ${y1} C${x1} ${c1y}, ${x2} ${c2y}, ${x2} ${y2}`;
  }
  return `<path d="${d}" fill="none" stroke="${color}" stroke-width="1.6" class="gg-edge gg-edge-${style}"/>`;
}

export function gitGraphNodeCircle(cx: number, cy: number, color: string, opts: { kind?: string; diamond?: boolean; hollow?: boolean; dashed?: boolean } = {}): string {
  const r = GG_NODE_RADIUS;
  const cls = `gg-node gg-node-${opts.kind || 'normal'}`;
  if (opts.diamond) {
    const pts = `${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`;
    return `<polygon points="${pts}" fill="${color}" class="${cls}"/>`;
  }
  if (opts.hollow) {
    return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#14141a" stroke="${color}" stroke-width="2" class="${cls}"/>`;
  }
  return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}" class="${cls}"/>`;
}

// --- Reference-label pills ---

type IconFn = (size?: number) => string;

/**
 * An icon's markup: projects-view.js's PICONS when it has one by that name,
 * else the few this tab brings itself.
 */
export function gitGraphIcon(name: string, size?: number): string {
  const picons = pageDeps.PICONS() as Record<string, unknown>;
  if (typeof picons[name] === 'function') return (picons[name] as IconFn)(size);
  const icon = GG_FALLBACK_ICONS[name];
  return typeof icon === 'function' ? icon(size || 14) : (icon || '');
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

type RefEntry = string | { name?: string; remote?: string; [key: string]: unknown } | null | undefined;
type RefName = string | null | undefined;
interface RemoteRef { remote: string; name: string; [key: string]: unknown }

export function gitGraphRefName(entry: RefEntry): RefName {
  return typeof entry === 'string' ? entry : (entry && entry.name);
}

export interface GgPillOptions {
  combineLocalAndRemote?: boolean;
  headBranchName?: string | null;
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
  const refs = (commit.refs || { heads: [], remotes: [], tags: [] }) as GgRefs;
  const remotes = (refs.remotes || []) as RemoteRef[];
  const pills: string[] = [];
  const usedRemotes = new Set<string>();
  const eh = attrEscaper();

  for (const headEntry of (refs.heads || []) as RefEntry[]) {
    const name = gitGraphRefName(headEntry);
    if (!name) continue;
    const isHead = !!commit.isHead && (opts.headBranchName ? name === opts.headBranchName : true);
    const matchingRemote = combine ? remotes.find(r => r.name === name && !usedRemotes.has(`${r.remote}/${r.name}`)) : null;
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

  for (const tagEntry of (refs.tags || []) as RefEntry[]) {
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
