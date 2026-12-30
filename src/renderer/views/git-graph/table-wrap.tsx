// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph's table wrapper (the header, the rows and Load More) with the widths it gives them (paint.tsx draws it
// and re-exports it).
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { GgProject, GgState } from './types';
import { gitGraphRepoName, gitGraphShownRepos } from './state';
import { pageDeps } from './page-deps';
import { GitGraphHeader, GitGraphTBody, gitGraphDraggedColumns, gitGraphHoldGraphWidth, gitGraphScrollAutoLoad } from './table';
import { useGgDraw, useGitGraphTopic, type GgDraw } from './root';
import { present } from '../../../common/present';
import { maybe } from '../../../common/maybe';

/** The table's width and height variables: what was measured at this draw, else what the columns were dragged to. */
function gitGraphTableWrapVars(state: GgState, multi: boolean, draw: number, sizes: { measured: { width: number; draw: number } | null; detailsMax: { px: number; draw: number } | null }): Record<string, string> {
  const { measured, detailsMax } = sizes;
  const vars: Record<string, string> = {};
  if (multi) vars['--gg-repo-col'] = `${gitGraphRepoColumnWidth(state)}px`;
  const dragged = gitGraphDraggedColumns(state);
  if (measured && measured.draw === draw) vars['--gg-graph-width'] = `${state.columnWidths.graph || measured.width}px`;
  else if (dragged && dragged.has('graph') && state.columnWidths.graph) vars['--gg-graph-width'] = `${state.columnWidths.graph}px`;
  if (detailsMax && detailsMax.draw === draw) vars['--gg-details-max'] = `${detailsMax.px}px`;
  return vars;
}

/** What reads more commits: the table scrolled near its end (unless turned off) and Load More; nothing without a draw. */
function gitGraphMoreHandlers(ctx: GgDraw | null, state: GgState) {
  if (!ctx) return {};
  const automatic = maybe(state.loadMoreAutomatically) !== false;
  return {
    onScroll: automatic ? (e: { currentTarget: HTMLDivElement }) => gitGraphScrollAutoLoad(ctx.project, ctx.state, ctx.body, e.currentTarget) : undefined,
    loadMore: () => {
      void pageDeps.gitGraphLoadGraph(ctx.project, ctx.state, ctx.body, { reset: false });
    },
  };
}

/**
 * The table's wrapper: the header, the rows and Load More. Its classes and
 * width variables are its state: gg-no-select follows the Selection mode,
 * --gg-repo-col and --gg-graph-width the columns' widths (and the graph's,
 * measured once the rows are on screen), --gg-details-max three quarters of
 * the table's height. Scrolling near its end loads more commits.
 */
export function GitGraphTableWrap({ project, state, multi }: Readonly<{ project: GgProject; state: GgState; multi: boolean }>) {
  const ctx = useGgDraw();
  const draw = ctx ? ctx.draw : 0;
  useGitGraphTopic(state, 'checks');
  useGitGraphTopic(state, 'columns');
  const drawRef = useRef(draw);
  drawRef.current = draw;
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [measured, setMeasured] = useState<{ width: number; draw: number } | null>(null);
  const [detailsMax, setDetailsMax] = useState<{ px: number; draw: number } | null>(null);
  const hold = useCallback((el: HTMLDivElement | null) => {
    wrapRef.current = el;
    if (el) gitGraphHoldGraphWidth(el, (width) => setMeasured(width == null ? null : { width, draw: drawRef.current }));
  }, []);
  // The inline panel's ceiling, fitted at each draw and as the window is resized .
  useLayoutEffect(() => {
    if (state.detailsResizeObserver) {
      state.detailsResizeObserver.disconnect();
      state.detailsResizeObserver = null;
    }
    // The table's element is held (hold) before the layout effects run.
    const wrap = present(wrapRef.current, 'table of the History');
    const fit = () => {
      if (wrap.clientHeight) setDetailsMax({ px: Math.round(wrap.clientHeight * 0.75), draw: drawRef.current });
    };
    fit();
    if (typeof ResizeObserver === 'function') {
      state.detailsResizeObserver = new ResizeObserver(fit);
      state.detailsResizeObserver.observe(wrap);
    }
  }, [state, draw]);
  const className = `gg-table-wrap${state.selecting ? '' : ' gg-no-select'}${multi ? ' gg-multi-repo' : ''}`;
  const vars = gitGraphTableWrapVars(state, multi, draw, { measured, detailsMax });
  const style = Object.keys(vars).length ? (vars as CSSProperties) : undefined;
  const { onScroll, loadMore } = gitGraphMoreHandlers(ctx, state);
  return (
    <div className={className} style={style} ref={hold} onScroll={onScroll}>
      <GitGraphHeader state={state} />
      <GitGraphTBody project={project} state={state} />
      {state.hasMore ? (
        <button type="button" className="gg-load-more" id="gg-load-more" onClick={loadMore}>
          Load More Commits
        </button>
      ) : null}
    </div>
  );
}

/**
 * The Repository column's width: the one the user dragged it to, else enough
 * for the longest name shown (names of one project often share a prefix, so
 * cutting them early would make them look alike), within reason.
 */
export function gitGraphRepoColumnWidth(state: GgState): number {
  const dragged = Number(maybe(state.columnWidths)?.repo);
  if (dragged) return dragged;
  const names = gitGraphShownRepos(state).map((repo) => gitGraphRepoName(state, repo.path));
  const longest = names.reduce((max, name) => Math.max(max, name.length), 0);
  return Math.max(90, Math.min(220, Math.round(longest * 6.6) + 22));
}
