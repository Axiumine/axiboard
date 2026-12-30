// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Git Graph" project tab: the table (its columns, header, rows and the wiring
// of them), the avatars, a row's click, the ticks of the first column and the
// compare slot. Ported 1:1 from the legacy project-git-graph-view.js (lines
// 1697-2147): names, signatures and behaviour unchanged. The header, the rows,
// the ref pills, the Repository cell and the compare slot are React components
// drawn in the tab's live root (paint.tsx, root.tsx), which keeps them between
// draws (rows keyed by commit); the rows' clicks are heard by the table body.
// The graph's <svg> is measured after the rows are on screen and drawn into the
// table by its own state (gitGraphSetGraphClip), and the parts that change
// without a new draw (the ticks, the Find marks, the ticked count, the compare
// buttons, an avatar) redraw on their own.
import { useMemo } from 'react';
import type { CSSProperties, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent, ReactElement } from 'react';
import type { GgCtx, GgProject, GgState } from './types';
import { gitGraphApi, gitGraphCheckedCount, gitGraphCompareBase, gitGraphIsMulti, gitGraphIsOpenRecord, gitGraphMixedRepos, gitGraphNoRowsText, gitGraphRowRepo, gitGraphRowView, gitGraphSaveUiPrefs } from './state';
import { pageDeps } from './page-deps';
import { present } from '../../../common/present';
import { maybe } from '../../../common/maybe';
import { GG_COMPARE_MAX } from './compare/compare';
import type { CompareSpec } from './compare/compare';
import { closestFrom } from './view-values';
import { gitGraphRenderGraphSvg } from './render';
import { gitGraphQueueAvatarFetch } from './avatar-fetch';
import { GitGraphCompareButtons } from './compare/CompareButtons';
import { gitGraphNotify, useGgDraw, useGitGraphTopic } from './root';
import type { GgDraw } from './root';
import type { GgDoubleClickCtx } from './menu-ctx';
import { GgInlineDetails, gitGraphCloseDetails, gitGraphOpenDetails } from './details';
import { GG_COLUMNS, gitGraphAvatarsEnabled, gitGraphDragColumn, gitGraphDrawGraph, gitGraphFindMarks, gitGraphFlashing, useGraphClip } from './table-holds';
import type { GgFindMark } from './table-holds';
import { GitGraphClip, gitGraphTooltipText } from './table-cells';
import { GitGraphRowLive, isTicked } from './table-row';
import type { GgRepoMeta, GgShowCols } from './table-cells';
import { gitGraphBodyHandlers } from './table-events';
import type { GgBodyPorts } from './table-events';
import { gitGraphSelectionEntries } from './table-menu';
import type { GgMenuItem } from './table-menu';

export { gitGraphCheckedCount, gitGraphCompareBase, gitGraphIsOpenRecord } from './state';
export { GG_COLUMNS, gitGraphAvatarUrlFor, gitGraphAvatarsEnabled, gitGraphClearFindMarks, gitGraphDraggedColumns, gitGraphFindMarks, gitGraphFlashRow, gitGraphHoldGraphWidth, gitGraphIsAncestor, gitGraphNoteColumnDrag, gitGraphSetGraphClip } from './table-holds';
export { GitGraphClip, GitGraphRepoCell } from './table-cells';
export type { GgRepoMeta, GgShowCols } from './table-cells';
export { gitGraphInSelectCell } from './table-events';
export { GitGraphRefPills, GitGraphRow } from './table-row';
export type { GitGraphRowProps } from './table-row';

type GgBody = HTMLElement;

// --- Table header ---

export function GitGraphHeader({ state }: Readonly<{ state: GgState }>) {
  const ctx = useGgDraw();
  // A column's width follows the drag (gitGraphStartColumnResize).
  useGitGraphTopic(state, 'columns');
  const multi = gitGraphIsMulti(state);
  const columns = GG_COLUMNS.filter((col) => (!col.multiOnly || multi) && (!col.hideable || state.columns[col.key]));
  const onContextMenu = ctx
    ? (e: ReactMouseEvent<HTMLDivElement>) => {
        e.preventDefault();
        pageDeps.gitGraphOpenContextMenu(ctx, e.currentTarget, { x: e.clientX, y: e.clientY });
      }
    : undefined;
  return (
    <div className="gg-thead" id="gg-thead" data-gg-kind="column-header" onContextMenu={onContextMenu}>
      <div className="gg-th gg-th-select" data-col="select"></div>
      {columns.map((col) => {
        const style: CSSProperties | undefined = state.columnWidths[col.key] ? { width: `${state.columnWidths[col.key]}px` } : undefined;
        const onPointerDown = ctx ? (e: ReactPointerEvent<HTMLSpanElement>) => gitGraphStartColumnResize(ctx.project, ctx.state, e, col.key) : undefined;
        return (
          <div key={col.key} className="gg-th" data-col={col.key} style={style}>
            {col.label}
            <span className="gg-col-resizer" data-col={col.key} onPointerDown={onPointerDown}></span>
          </div>
        );
      })}
    </div>
  );
}

/** A drag of a column's edge (gitGraphDragColumn); the widths are saved when it is let go. */
export function gitGraphStartColumnResize(project: GgProject, state: GgState, e: Pick<PointerEvent, 'preventDefault' | 'currentTarget' | 'clientX'>, col: string): void {
  gitGraphDragColumn(state, e, col, () => {
    gitGraphSaveUiPrefs(project.id, state);
    void pageDeps.gitGraphPatchRepoConfig(project, state, { columnWidths: { ...state.columnWidths } });
  });
}

// --- Rows ---

/** What the rows draw of the tab's state besides each row: the ticks as at the draw and now, the Find marks. */
interface GgRowsLive {
  /** The ticks when the tab was drawn: a box's checked attribute (its live state follows `checked`). */
  drawnChecks?: ReadonlySet<string>;
  marks?: ReadonlyMap<number, GgFindMark>;
  /** The commit whose row flashes. */
  flash?: string | null;
  draw?: number;
}

/** The ticked commits; none where the state holds no set of them yet. */
const tickedOf = (state: GgState): Iterable<string> => maybe(state.checkedHashes) || [];

/** The rows, each keyed by its commit (a row stays the same element when the table is drawn again). */
function gitGraphRowElements(state: GgState, showCols: GgShowCols, live: GgRowsLive): ReactElement[] {
  const out: ReactElement[] = [];
  for (const [index, row] of state.rows.entries()) {
    const checked = isTicked(state, row.hash);
    const layoutEntry = state.layout.at(index);
    const findMark = live.marks?.get(index);
    out.push(
      <GitGraphRowLive
        key={`row:${row.hash}`}
        row={row}
        {...(layoutEntry && { layoutEntry })}
        state={state}
        showCols={showCols}
        index={index}
        checked={checked}
        drawnChecked={live.drawnChecks ? live.drawnChecks.has(row.hash) : checked}
        {...(findMark && { findMark })}
        flash={!!live.flash && live.flash === row.hash}
        draw={live.draw ?? 0}
      />,
    );
  }
  return out;
}

export function GitGraphNoRows({ state }: Readonly<{ state: GgState }>) {
  return <div className="gg-empty-row">{gitGraphNoRowsText(state)}</div>;
}

/** The inline Commit Details open right under the row they belong to: the
 * commit's own row, or for a comparison the row clicked first. Only when that
 * row is no longer loaded do they fall to the end of the list. One list, keyed
 * by commit, so opening or closing the details moves no row. */
export function GitGraphRows({ project, state, live = {} }: Readonly<{ project: GgProject; state: GgState; live?: GgRowsLive }>) {
  const showCols = useMemo(
    () => gitGraphShowCols(project, state),
    // A new draw reads the columns again (the rows' Find and tick redraws do not).
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the draw is what says to read the columns again
    [project, state, live.draw],
  );
  if (!state.rows.length) return <GitGraphNoRows state={state} />;
  const data = state.detailsLocation === 'inline' ? state.detailsData : null;
  const anchor = data && (data.mode === 'compare' ? state.selectedHash : data.hash);
  // The rows go up to the first one that is the anchor; the details come after it (once).
  const at = data ? state.rows.findIndex((row) => row.hash === anchor) : -1;
  const rows = gitGraphRowElements(state, showCols, live);
  if (data) rows.splice(at < 0 ? rows.length : at + 1, 0, <GgInlineDetails key="details" state={state} />);
  return <>{rows}</>;
}

/** { path: { name, color, title } } for the repositories of the History: what its Repository column shows. */
export function gitGraphRepoMeta(project: GgProject, state: GgState): Record<string, GgRepoMeta> {
  const repos = state.repositories || [];
  const colors = pageDeps.gitRepoColors(project, repos);
  const meta: Record<string, GgRepoMeta> = {};
  for (const repo of repos) {
    meta[repo.path] = {
      name: pageDeps.gitRepoTabLabel(repo) || repo.path,
      color: colors[repo.colorKey || repo.path] || '',
      title: repo.path,
    };
  }
  return meta;
}

/** Which columns the rows show (with several repositories, the repositories' names and colors). */
export function gitGraphShowCols(project: GgProject, state: GgState): GgShowCols {
  const showCols: GgShowCols = { date: state.columns.date, author: state.columns.author, commit: state.columns.commit };
  if (gitGraphIsMulti(state)) showCols.repoMeta = gitGraphRepoMeta(project, state);
  return showCols;
}

/** What a double-click reads of the tab: read when the table is drawn, as the draw left them. */
function gitGraphClickCtx(project: GgProject, state: GgState): GgDoubleClickCtx {
  const repo = (state.repositories || []).find((r) => r.path === state.selectedRepo);
  const localBranchNames = new Set(((state.refs && state.refs.heads) || []).map((h) => h.name));
  return { projectId: project.id, repoPath: repo?.path, localBranchNames };
}

/** What the table body's listeners do with the element each event is for. */
function gitGraphBodyPorts(ctx: GgDraw, clickCtx: GgDoubleClickCtx): GgBodyPorts {
  return {
    toggle: (hash) => gitGraphToggleChecked(ctx.project, ctx.state, ctx.body, hash),
    click: (el, event) => gitGraphHandleRowClick(ctx, el, event),
    doubleClick: (el) => pageDeps.gitGraphHandleDoubleClick(ctx, el, clickCtx),
    contextMenu: (el, position) => pageDeps.gitGraphOpenContextMenu(ctx, el, position),
    hover: (el) => gitGraphShowTooltip(el, ctx.state),
  };
}

/**
 * The rows, under the graph's clip once gitGraphMeasureGraph has measured them
 * (gitGraphSetGraphClip): drawing the clip leaves the rows as they are. The
 * rows' clicks, double-clicks and right-clicks are heard here, for the
 * innermost element with a data-gg-kind (a ref pill or a stash badge before
 * its row), each stopping there.
 */
export function GitGraphTBody({ project, state }: Readonly<{ project: GgProject; state: GgState }>) {
  const ctx = useGgDraw();
  const draw = ctx ? ctx.draw : 0;
  // The ticks and the Find marks redraw the rows they change, without a draw of the tab.
  useGitGraphTopic(state, 'checks');
  useGitGraphTopic(state, 'find');
  useGitGraphTopic(state, 'flash');
  const { clip, hold } = useGraphClip(draw);
  // The ticks as the draw found them: a box's checked attribute stays that until the next draw.
  const drawnChecks = useMemo(
    () => new Set(tickedOf(state)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the draw is what says to read the ticks again
    [state, draw],
  );
  const marks = new Map(gitGraphFindMarks(state));
  const flash = gitGraphFlashing(state, draw);
  const clickCtx = gitGraphClickCtx(project, state);
  const handlers = gitGraphBodyHandlers(ctx ? gitGraphBodyPorts(ctx, clickCtx) : null);
  return (
    <div className="gg-tbody" id="gg-tbody" ref={hold} {...handlers}>
      {clip && clip.draw === draw ? <GitGraphClip height={clip.clip.height} svg={clip.clip.svg} /> : null}
      <GitGraphRows project={project} state={state} live={{ drawnChecks, marks, flash, draw }} />
    </div>
  );
}

/**
 * What follows a draw of the rows (no listeners: the rows' are GitGraphTBody's):
 * the graph's <svg> measured against the rows on screen and drawn over them,
 * the graph column's width, and the avatars asked for.
 */
export function gitGraphRowsDrawn(project: GgProject, state: GgState, body: GgBody): void {
  const tbody = body.querySelector<HTMLElement>('#gg-tbody');
  if (!tbody) return;
  gitGraphDrawGraph(body, tbody, state.rows.length, (places) =>
    gitGraphRenderGraphSvg(state.rows, state.layout, {
      style: state.graphStyle,
      uncommittedChangesStyle: state.uncommittedChangesStyle,
      palette: state.graphColours,
      ...places,
    }),
  );

  // Each avatar is asked for through a repository that has a commit of that author.
  const avatars = new Map<string, string | undefined>();
  for (const row of state.rows) {
    if (row.kind !== 'commit' || !row.authorEmail || avatars.has(row.authorEmail)) continue;
    if (gitGraphAvatarsEnabled(state, gitGraphRowView(state, row.hash))) avatars.set(row.authorEmail, row.repoPath);
  }
  avatars.forEach((repoPath, email) => gitGraphQueueAvatarFetch({ project, state, body }, email, repoPath));
}

/** Near the end of the table, the next commits load (unless the user turned it off): the table wrapper's scroll (GitGraphTableWrap). */
export function gitGraphScrollAutoLoad(project: GgProject, state: GgState, body: GgBody, wrap: HTMLElement): void {
  if (state.loadingMore || !state.hasMore) return;
  if (wrap.scrollTop + wrap.clientHeight >= wrap.scrollHeight - 80) {
    void pageDeps.gitGraphLoadGraph(project, state, body, { reset: false });
  }
}

// --- Avatars ---
//
// git-graph-render.js only turns an already-known URL into markup
// (gitGraphAvatarHtml); this file owns the actual fetch-and-cache, exactly
// like every other window.api call in this file.

/** A click opens the commit's record; on the record already open it closes it,
 * and it stays closed. The second click of a double-click (which checks the
 * commit out) leaves the record as the first click made it. */
export function gitGraphHandleRowClick({ project, state, body }: GgCtx, el: HTMLElement, event: MouseEvent): void {
  const hash = el.dataset.ggHash;
  if (!hash) return;
  if (event.detail > 1) return;
  // nosemgrep: ajinabraham.njsscan.crypto.timing_attack_node.node_timing_attack -- a commit's hash or a row's key, which is no secret
  const row = state.rows.find((r) => r.hash === hash);
  if ((event.ctrlKey || event.metaKey) && gitGraphCompareWithSelected(project, state, body, hash)) return;
  if (gitGraphIsOpenRecord(state, hash)) {
    gitGraphCloseDetails(project, state, body);
    return;
  }
  state.selectedHash = hash;
  state.compareHash = null;
  gitGraphOpenDetails(project, state, body, row);
}

/** Compares `hash` with the selected commit (the one open, or the only one
 * ticked for Compare): Ctrl/Cmd+click and the right-click menu. The open
 * record closes and the comparison opens over the History, the same as for
 * ticked commits, the older of the two first. False when there is no other
 * commit selected. */
export function gitGraphCompareWithSelected(project: GgProject, state: GgState, body: GgBody, hash: string | undefined): boolean {
  const base = gitGraphCompareBase(state);
  if (!base || base.hash === hash) return false;
  const hashes = pageDeps.gitGraphCompareOrder(state.rows, [base.hash, hash]);
  if (hashes.length !== 2) return false;
  // Compare works within one repository.
  if (gitGraphMixedRepos(hashes)) return false;
  if (state.detailsData || state.selectedHash) gitGraphCloseDetails(project, state, body);
  const repo = gitGraphRowRepo(state, present(hashes[0], 'oldest commit compared'));
  pageDeps.gitGraphShowComparePopup(pageDeps.gitGraphCompareSpecFor(project.id, repo ? repo.path : state.selectedRepo, state.rows, hashes));
  return true;
}

// --- The first column: commits ticked for Compare (git-graph-compare.js) ---

/** The toolbar's "•••" (gitGraphSelectionEntries); Select All takes the loaded commits, or the ones found while searching. */
export function gitGraphSelectionMenuItems(project: GgProject, state: GgState, body: GgBody): GgMenuItem[] {
  const count = state.selecting ? gitGraphCheckedCount(state) : 0;
  const visible = state.selecting ? pageDeps.gitGraphSelectAllHashes(state) : [];
  const ticked = (hashes: () => void) => () => {
    hashes();
    gitGraphRefreshChecks(project, state);
  };
  return gitGraphSelectionEntries(state.selecting, {
    count,
    enable: () => gitGraphSetSelecting(project, state, body, true),
    selectAll: ticked(() => {
      for (const hash of visible) state.checkedHashes.add(hash);
    }),
    deselectAll: ticked(() => state.checkedHashes.clear()),
    invert: ticked(() => {
      const was = new Set(state.checkedHashes);
      state.checkedHashes = new Set(visible.filter((hash) => !was.has(hash)));
    }),
    cancel: () => gitGraphSetSelecting(project, state, body, false),
  });
}

/** Show or hide the first column; hiding it unticks every commit. */
export function gitGraphSetSelecting(project: GgProject, state: GgState, body: GgBody, on: boolean): void {
  state.selecting = on;
  if (!on) state.checkedHashes.clear();
  // The table's gg-no-select (GitGraphTableWrap) and the ticked count (GitGraphSelectedCount) redraw with the checks.
  gitGraphRefreshChecks(project, state);
}

/** The toolbar's Compare buttons (the compare module's), redrawn with the ticks; their clicks are heard by the slot. */
export function GitGraphCompareSlot({ state }: Readonly<{ state: GgState }>) {
  const ctx = useGgDraw();
  useGitGraphTopic(state, 'checks');
  const ticked = pageDeps.gitGraphCompareOrder(state.rows, tickedOf(state));
  const onClick = ctx
    ? (e: ReactMouseEvent<HTMLSpanElement>) => {
        const button = closestFrom(e.target, '#gg-compare-btn, #gg-compare-window-btn');
        if (button) gitGraphOpenCompare(ctx.project, ctx.state, { inWindow: button.id === 'gg-compare-window-btn' });
      }
    : undefined;
  return (
    <span className="gg-compare-slot" id="gg-compare-slot" onClick={onClick}>
      <GitGraphCompareButtons count={ticked.length} mixed={gitGraphMixedRepos(ticked)} />
    </span>
  );
}

/** "N selected" before the Selection button, while the first column is shown; redrawn with the ticks. */
export function GitGraphSelectedCount({ state }: Readonly<{ state: GgState }>) {
  useGitGraphTopic(state, 'checks');
  return state.selecting ? <span className="gg-selected-count" id="gg-selected-count">{`${gitGraphCheckedCount(state)} selected`}</span> : null;
}

/** Ticks `hash` (or unticks it), without repainting the table. */
export function gitGraphToggleChecked(project: GgProject, state: GgState, body: GgBody, hash: string | undefined): void {
  if (!hash) return;
  if (state.checkedHashes.has(hash)) state.checkedHashes.delete(hash);
  else state.checkedHashes.add(hash);
  gitGraphRefreshChecks(project, state);
}

/** The ticks on the rows, and the toolbar's Clear and Compare, as the ticked commits now are: they redraw (GitGraphTBody, GitGraphCompareSlot, GitGraphSelectedCount, GitGraphTableWrap). */
export function gitGraphRefreshChecks(_project: GgProject, state: GgState): void {
  gitGraphNotify(state, 'checks');
}

/** What Compare compares: the ticked commits, oldest first, with their names and titles. */
export type GgCompareSpec = CompareSpec;

/** What Compare compares: the ticked commits, oldest first, with their names and titles. Null outside 2 to GG_COMPARE_MAX. */
export function gitGraphCompareSpec(project: GgProject, state: GgState): GgCompareSpec | null {
  const hashes = pageDeps.gitGraphCompareOrder(state.rows, tickedOf(state));
  if (hashes.length < 2 || hashes.length > GG_COMPARE_MAX) return null;
  // Commits of several repositories cannot be compared.
  if (gitGraphMixedRepos(hashes)) return null;
  const repo = gitGraphRowRepo(state, present(hashes[0], 'oldest commit compared'));
  return pageDeps.gitGraphCompareSpecFor(project.id, repo ? repo.path : state.selectedRepo, state.rows, hashes);
}

export function gitGraphOpenCompare(project: GgProject, state: GgState, { inWindow }: { inWindow: boolean }): GgCompareSpec | null {
  const spec = gitGraphCompareSpec(project, state);
  if (!spec) return null;
  if (inWindow) void gitGraphApi('openGitCompareWindow', spec.projectId, spec.repoPath, spec.hashes, spec.labels, spec.subjects);
  else pageDeps.gitGraphShowComparePopup(spec);
  return spec;
}

export function gitGraphShowTooltip(el: HTMLElement, state: GgState): void {
  const hash = el.dataset.ggHash;
  // nosemgrep: ajinabraham.njsscan.crypto.timing_attack_node.node_timing_attack -- a commit's hash or a row's key, which is no secret
  const row = state.rows.find((r) => r.hash === hash);
  if (!row) return;
  el.title = gitGraphTooltipText(row);
}
