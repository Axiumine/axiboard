// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Git Graph" project tab: painting the tab's body (gitGraphPaint), the inline
// details' scroll positions, the repository tabs and their selection, and the
// line of repositories that could not be read. Ported 1:1 from the legacy
// project-git-graph-view.js (lines 1134-1375): names, signatures and behaviour
// unchanged. The tab is a live React root on its body (gitGraphDraw): the
// states of the tab (no folders, not a repository, error, loading) or the
// repository tabs, the control bar, the slice errors, the find widget, the
// table and the hosts of the details and the settings, in the same order as
// before. The root keeps its elements between draws and its components listen
// through their own handlers; after a draw the paint does only what is not a
// listener (gitGraphPaint).
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import type { GgCtx, GgProject, GgRepo, GgSlice, GgState } from './types';
import { gitGraphAdoptPrimary, gitGraphApi, gitGraphCopySettings, gitGraphForgetRepository, gitGraphIsMulti, gitGraphRepoName, gitGraphSaveUiPrefs, gitGraphSelection, gitGraphShownRepos } from './state';
import { pageDeps } from './page-deps';
import { gitGraphFocusPending, gitGraphLoadGraph, gitGraphOpenPendingUncommitted, gitGraphReloadSlice, gitGraphStillActive } from './data';
import { GgFindWidget, gitGraphFindDrawn } from './find';
import { GgDetailsBody, gitGraphDetailsDrawn, gitGraphIsUncommittedOpen, gitGraphMaybeAutoCenterDetails, gitGraphRenderDetailsPanel } from './details';
import { GitGraphControlBar, GitGraphProgressBar, GitGraphProjectFolderButton, gitGraphControlBarDrawn } from './control-bar';
import { GitGraphHeader, GitGraphTBody, gitGraphClearFindMarks, gitGraphDraggedColumns, gitGraphHoldGraphWidth, gitGraphRowsDrawn, gitGraphScrollAutoLoad } from './table';
import { gitGraphDraw, gitGraphHoldHost, gitGraphHostStyle, gitGraphHostStyleOf, gitGraphUndraw, useGgDraw, useGitGraphTopic } from './root';
import { WorkspaceRepoTabs } from '../git-workspace/WorkspaceRepoTabs';
import { dropKeptFileView } from './file-viewers';
import type { RepoTabRepo } from '../worktrees/repo-tabs';
import { present } from '../../../common/present';
import { GitGraphLoading, GitGraphNotRepo, GitGraphTabShell } from './tab-states';
import { gitGraphInlineScrolls, gitGraphResetInlineScrolls, gitGraphRestoreInlineScrolls } from './inline-scrolls';
import type { GgInlineScrolls } from './inline-scrolls';

export { gitGraphDetailsKey, gitGraphInlineScrolls, gitGraphRestoreInlineScrolls } from './inline-scrolls';

type GgBody = HTMLElement;

// --- Painting ---

/** What the tab shows when no folder is attached to the project; the project folder can be put under Git from here. */
export function GitGraphNoFolders({ state }: { state?: GgState }) {
  const offer = !!state && !!state.projectFolder && !state.projectFolder.git;
  return (
    <div className="gg-empty-state">
      <div className="gg-empty-title">No folders attached</div>
      <div>Attach a repository to this project to see its history here.</div>
      {offer ? (
        <div className="gg-empty-actions">
          <div>Or put the project folder itself under Git: it becomes the first tab, "project".</div>
          <GitGraphProjectFolderButton state={state} />
        </div>
      ) : null}
    </div>
  );
}

export { GitGraphReadingRepository } from './reading';
export { GitGraphLoading, GitGraphNotRepo, GitGraphTabShell };

export function GitGraphErrorState({ multi, error }: { multi: boolean; error: string }) {
  const ctx = useGgDraw();
  const title = multi ? 'Git Graph could not load these repositories' : 'Git Graph could not load this repository';
  const retry = ctx ? () => gitGraphLoadGraph(ctx.project, ctx.state, ctx.body, { reset: true }) : undefined;
  return (
    <div className="gg-error-state">
      <div className="gg-empty-title">{title}</div>
      <div>{error}</div>
      <button type="button" className="ws-btn" id="gg-retry" onClick={retry}>
        Retry
      </button>
    </div>
  );
}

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

/**
 * The table's wrapper: the header, the rows and Load More. Its classes and
 * width variables are its state: gg-no-select follows the Selection mode,
 * --gg-repo-col and --gg-graph-width the columns' widths (and the graph's,
 * measured once the rows are on screen), --gg-details-max three quarters of
 * the table's height. Scrolling near its end loads more commits.
 */
export function GitGraphTableWrap({ project, state, multi }: { project: GgProject; state: GgState; multi: boolean }) {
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
  const onScroll = ctx && state.loadMoreAutomatically !== false ? (e: { currentTarget: HTMLDivElement }) => gitGraphScrollAutoLoad(ctx.project, ctx.state, ctx.body, e.currentTarget) : undefined;
  const loadMore = ctx ? () => gitGraphLoadGraph(ctx.project, ctx.state, ctx.body, { reset: false }) : undefined;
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

/** A host of the tab other parts show, hide and place (gitGraphHostStyle): hidden as drawn. */
function GitGraphHost({ id, className }: { id: string; className: string }) {
  const ctx = useGgDraw();
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  useGitGraphTopic(el || hostless, 'host');
  const hold = useCallback(
    (node: HTMLDivElement | null) => {
      if (node && ctx) gitGraphHoldHost(node, ctx.body);
      setEl(node);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the context is new at each draw; only its body is read
    [ctx?.body],
  );
  const style = (ctx && gitGraphHostStyleOf(el, ctx.draw)) || { display: 'none' };
  return <div className={className} id={id} style={style as CSSProperties} ref={hold}></div>;
}

const hostless = {};

/** The places the details and the settings are drawn into. */
export function GitGraphPanelHosts() {
  return (
    <>
      <GitGraphHost className="gg-details-docked" id="gg-details-docked" />
      <GitGraphHost className="gg-settings-drawer" id="gg-settings-drawer" />
    </>
  );
}

interface GgPaintOptions {
  preserveScroll?: boolean;
}

export function gitGraphPaint(project: GgProject, state: GgState, body: GgBody, opts: GgPaintOptions = {}): void {
  const scrolls = gitGraphScrollsBefore(body, state, !!opts.preserveScroll);
  // What a draw of the tab starts again: the Find marks, a drag's widths.
  gitGraphClearFindMarks(state);
  gitGraphDraggedColumns(state)?.clear();
  const ctx = { project, state, body };
  const draw = (node: ReactNode) => gitGraphDraw(body, node, { keep: true, ctx });

  const repos = state.repositories || [];
  if (!repos.length) {
    draw(<GitGraphNoFolders state={state} />);
    return;
  }
  const { repo, multi } = gitGraphPickRepo(state, repos);
  const tabs = (
    <>
      <GitGraphHistoryTabs project={project} state={state} />
      <GitGraphUnread state={state} />
    </>
  );
  const instead = gitGraphInsteadOfHistory(state, repo, multi);
  if (instead) {
    draw(
      <GitGraphTabShell>
        {tabs}
        {instead}
      </GitGraphTabShell>,
    );
    return;
  }

  gitGraphDropGoneUncommitted(state);
  const maximized = !!state.uncommittedMaximized;
  draw(gitGraphHistoryShell(ctx, tabs, { multi, maximized }));
  gitGraphAfterDraw(ctx, scrolls, maximized);
}

/** Where the table and the inline panel were scrolled before a draw that keeps them there. */
interface GgScrolls {
  top: number | null;
  inner: GgInlineScrolls | null;
}

function gitGraphScrollsBefore(body: GgBody, state: GgState, preserve: boolean): GgScrolls {
  if (!preserve) return { top: null, inner: null };
  const wrap = body.querySelector<HTMLElement>('.gg-table-wrap');
  return { top: wrap ? wrap.scrollTop : null, inner: gitGraphInlineScrolls(body, state) };
}

/** The repository the tab is painted for (it becomes the selected one), and whether several are shown. */
function gitGraphPickRepo(state: GgState, repos: GgRepo[]): { repo: GgRepo; multi: boolean } {
  const shown = gitGraphShownRepos(state);
  const multi = shown.length > 1;
  const repo = present((multi ? shown.find((r) => r.path === state.selectedRepo) : null) || repos.find((r) => r.path === state.selectedRepo) || repos[0], 'repository shown');
  state.selectedRepo = repo.path;
  return { repo, multi };
}

/** What stands in the History's place under the tabs, or null when there is a History to draw. */
function gitGraphInsteadOfHistory(state: GgState, repo: GgRepo, multi: boolean): ReactElement | null {
  if (!multi && repo.git === false) return <GitGraphNotRepo path={repo.path} />;
  if (state.error) return <GitGraphErrorState multi={multi} error={state.error} />;
  if (state.loading && !state.rows.length) return <GitGraphLoading />;
  return null;
}

function gitGraphDropGoneUncommitted(state: GgState): void {
  // Committed, stashed or discarded to the last file: the Uncommitted Changes
  // row is gone from the loaded rows, and its panel with it.
  if (gitGraphIsUncommittedOpen(state) && !state.loading && state.rows.length) {
    const hash = state.detailsData?.hash;
    // nosemgrep: ajinabraham.njsscan.crypto.timing_attack_node.node_timing_attack -- the key of a row of the History (here the uncommitted one), which is no secret
    if (!state.rows.some((r) => r.hash === hash)) {
      state.detailsData = null;
      state.selectedHash = null;
    }
  }
  // The Uncommitted Changes expanded over the History take the table's place;
  // the bars above stay (the branch, its Pull, Fetch).
  if (state.uncommittedMaximized && !gitGraphIsUncommittedOpen(state)) state.uncommittedMaximized = false;
}

function gitGraphHistoryShell({ project, state }: GgCtx, tabs: ReactNode, { multi, maximized }: { multi: boolean; maximized: boolean }): ReactElement {
  return (
    <GitGraphTabShell className={`gg-tab-shell gg-ref-align-${state.referenceLabelAlignment || 'normal'}`}>
      {/* The bar of a running action (Fetch…) comes first. */}
      <GitGraphProgressBar state={state} />
      {tabs}
      <GitGraphControlBar project={project} state={state} />
      {multi ? <GitGraphSliceErrors state={state} /> : null}
      {maximized ? null : <GgFindWidget state={state} />}
      {maximized ? (
        <div className="gg-details gg-details-maximized" id="gg-details-maximized">
          <GgDetailsBody state={state} />
        </div>
      ) : (
        <GitGraphTableWrap project={project} state={state} multi={multi} />
      )}
      <GitGraphPanelHosts />
    </GitGraphTabShell>
  );
}

/**
 * What follows the draw (the listeners are the components' own): the
 * Branches dropdown open again, Find's focus, the graph measured over the
 * rows and the avatars asked for.
 */
function gitGraphAfterDraw(ctx: GgCtx, scrolls: GgScrolls, maximized: boolean): void {
  const { project, state, body } = ctx;
  gitGraphControlBarDrawn(project, state, body);
  gitGraphFindDrawn(state, body);
  gitGraphRowsDrawn(project, state, body);
  // Before the details: bringing a just-opened panel into view starts from
  // here. The table keeps its element: a fresh load starts at the top, as a
  // new table did.
  const newWrap = body.querySelector<HTMLElement>('.gg-table-wrap');
  if (newWrap) newWrap.scrollTop = scrolls.top ?? 0;
  gitGraphResetInlineScrolls(body, state, scrolls.inner);
  gitGraphRestoreInlineScrolls(body, state, scrolls.inner);
  gitGraphPlaceDetails(ctx, maximized);
  // A viewer kept for a panel that is no longer drawn is let go.
  dropKeptFileView(state);
  if (state.settingsOpen) pageDeps.gitGraphRenderSettingsDrawer(project, state, body);
}

/** The open record where it goes: docked beside the table, or back into the inline panel drawn with the rows. */
function gitGraphPlaceDetails({ project, state, body }: GgCtx, maximized: boolean): void {
  if (state.detailsData && state.detailsLocation === 'docked' && !maximized) {
    gitGraphRenderDetailsPanel(project, state, body);
    return;
  }
  // The docked host keeps its element across draws: without a record docked in it, it is empty, as drawn.
  const dock = body.querySelector<HTMLElement>('#gg-details-docked');
  if (maximized && dock) gitGraphHostStyle(dock, { display: 'none' });
  gitGraphUndraw(dock);
  // Inline mode's details were drawn with the rows (GitGraphRows,
  // GgInlineDetails): their viewer goes back in its place.
  const inline = state.detailsData ? body.querySelector<HTMLElement>('#gg-details-inline') : null;
  if (inline) {
    gitGraphDetailsDrawn(project, state, body, inline);
    gitGraphMaybeAutoCenterDetails(state, inline);
  }
}

/**
 * The Repository column's width: the one the user dragged it to, else enough
 * for the longest name shown (names of one project often share a prefix, so
 * cutting them early would make them look alike), within reason.
 */
export function gitGraphRepoColumnWidth(state: GgState): number {
  const dragged = state.columnWidths && Number(state.columnWidths.repo);
  if (dragged) return dragged;
  const names = gitGraphShownRepos(state).map((repo) => gitGraphRepoName(state, repo.path));
  const longest = names.reduce((max, name) => Math.max(max, String(name).length), 0);
  return Math.max(90, Math.min(220, Math.round(longest * 6.6) + 22));
}

/**
 * The History's repository tabs (at the top of the Git tab, WorkspaceRepoTabs): a
 * name shows that repository alone, the checkbox on hover adds or takes away
 * one (the handlers of repo-tabs.ts's gitRepoSelectOnly and gitRepoToggle).
 */
export function GitGraphHistoryTabs({ project, state }: { project: GgProject; state: GgState }) {
  const ctx = useGgDraw();
  const repos = state.repositories || [];
  const colors = pageDeps.gitRepoColors(project, repos);
  const onOnly = ctx
    ? (repo: RepoTabRepo) => {
        gitGraphChangeSelection(ctx.project, ctx.state, ctx.body, () => pageDeps.gitRepoSelectOnly(ctx.state, repos, repo));
      }
    : undefined;
  const onToggle = ctx ? (repo: RepoTabRepo) => gitGraphChangeSelection(ctx.project, ctx.state, ctx.body, () => pageDeps.gitRepoToggle(ctx.state, repos, repo)) : undefined;
  return <WorkspaceRepoTabs projectId={project.id} view="history" repos={repos} selection={gitGraphSelection(state)} multi colors={colors} onOnly={onOnly} onToggle={onToggle} />;
}

/**
 * What a change of the repositories shown does: the open record, the ticks,
 * the search and (when it turns the table into or out of a merged one) the
 * rows belong to the old selection. The old primary's settings go back to its
 * slice before the new primary's come in.
 */
export function gitGraphClearForSelection(state: GgState): void {
  state.selectedHash = null;
  state.compareHash = null;
  state.detailsData = null;
  state.openFile = null;
  dropKeptFileView(state);
  state.codeReview = null;
  state.lastViewedFilePath = null;
  state.checkedHashes.clear();
  state.findMatches = [];
  state.findIndex = -1;
  state.rows = [];
  state.layout = [];
  state.stagedCount = 0;
  // A record still being read is of what was shown: its answer is dropped.
  state.detailsRequest += 1;
}

/** Applies a change to the repositories shown (mutate() changes the state's selection, true when it did) and loads again. */
export function gitGraphChangeSelection(project: GgProject, state: GgState, body: GgBody, mutate: () => boolean): boolean {
  const wasMulti = gitGraphIsMulti(state);
  const before = state.selectedRepo;
  const oldSlice = state.slices && state.slices.get(String(before));
  if (oldSlice) gitGraphCopySettings(state, oldSlice);
  if (!mutate()) return false;
  const isMulti = gitGraphIsMulti(state);
  if (wasMulti || isMulti) gitGraphClearForSelection(state);
  else {
    state.selectedHash = null;
    state.detailsData = null;
    state.checkedHashes.clear();
  }
  if (state.selectedRepo !== before) {
    // Nothing of the former primary stays; what its slice holds of the new one comes in.
    gitGraphForgetRepository(state);
    gitGraphAdoptPrimary(state);
  }
  gitGraphSaveUiPrefs(project.id, state);
  void gitGraphLoadGraph(project, state, body, { reset: true });
  return true;
}

/** Try again: the repositories are read anew (each entry in its place, so the tabs stay), then the graph shown. */
export async function gitGraphRetryUnread(project: GgProject, state: GgState, body: GgBody): Promise<void> {
  if (state.unreadBusy) return;
  state.unreadBusy = true;
  gitGraphPaint(project, state, body, { preserveScroll: true });
  const result = await gitGraphApi('getProjectGitInfo', project.id).catch(() => null);
  state.unreadBusy = false;
  const fresh = new Map(((result?.ok && result.repositories) || []).map((repo) => [repo.path, repo]));
  state.repositories = (state.repositories || []).map((repo) => fresh.get(repo.path) || repo);
  if (!body.isConnected || !gitGraphStillActive(project)) return;
  gitGraphPaint(project, state, body, { preserveScroll: true });
  await gitGraphLoadGraph(project, state, body, { reset: true, keepScroll: true });
}

/** The History is on screen again, drawn as it was left: what may have changed meanwhile is read. */
export function gitGraphCatchUp(project: GgProject, state: GgState, body: GgBody): void {
  // A repository that was not read may answer by now.
  if (state.repositories?.some((repo) => repo.error)) void gitGraphRetryUnread(project, state, body);
  else gitGraphGoOn(project, state, body);
}

/** The same, where the repositories were just read. */
export function gitGraphGoOn(project: GgProject, state: GgState, body: GgBody): void {
  // Staged or committed meanwhile: what is on screen stays until the new rows arrive.
  if (state.stale) void gitGraphLoadGraph(project, state, body, { reset: true, keepScroll: true });
  else if (state.pendingUncommittedRepo) gitGraphOpenPendingUncommitted(project, state, body);
  else if (state.pendingFocusHash && !state.loading && !state.loadingMore) gitGraphFocusPending(project, state, body);
}

/**
 * The repositories shown whose branch and changes the desktop could not read
 * (`error` of getProjectGitInfo): why, and a way to read again. What git log
 * still gives of them is drawn below.
 */
export function GitGraphUnread({ state }: Readonly<{ state: GgState }>) {
  const ctx = useGgDraw();
  const unread = gitGraphShownRepos(state).filter((repo) => repo.error);
  if (!unread.length) return null;
  const reading = !!state.unreadBusy;
  const retry = ctx
    ? () => {
        void gitGraphRetryUnread(ctx.project, ctx.state, ctx.body);
      }
    : undefined;
  return (
    <div className="gg-slice-errors gg-unread">
      {unread.map((repo) => (
        <div key={repo.path} className="gg-slice-error">
          <span className="gg-slice-error-text" title={repo.error}>
            <strong>{gitGraphRepoName(state, repo.path)}</strong>
            {` could not be read: ${repo.error}`}
          </span>
          <button type="button" className="ws-btn" disabled={reading} onClick={retry}>
            {reading ? 'Reading…' : 'Try again'}
          </button>
        </div>
      ))}
    </div>
  );
}

/** A repository that could not be read, over the table that shows the others: one line each, with Retry. */
export function GitGraphSliceErrors({ state }: { state: GgState }) {
  const ctx = useGgDraw();
  const failed = [...(state.slices ? state.slices.values() : [])].filter((slice: GgSlice) => slice.error);
  if (!failed.length) return null;
  return (
    <div className="gg-slice-errors">
      {failed.map((slice: GgSlice) => {
        const name = gitGraphRepoName(state, slice.path);
        return (
          <div key={slice.path} className="gg-slice-error">
            <span className="gg-slice-error-text">
              <strong>{name}</strong>
              {` could not be read: ${slice.error}`}
            </span>
            <button type="button" className="ws-btn gg-slice-retry" data-path={slice.path} onClick={ctx ? () => gitGraphReloadSlice(ctx, slice.path, {}) : undefined}>
              Retry
            </button>
          </div>
        );
      })}
    </div>
  );
}
