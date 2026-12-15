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
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { CSSProperties, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent, ReactElement } from 'react';
import type { GgLayoutEntry, GgProject, GgRow, GgState } from './types';
import {
  gitGraphApi, gitGraphIsMulti, gitGraphMixedRepos, gitGraphRowRepo, gitGraphRowView,
  gitGraphSaveUiPrefs,
} from './state';
import { pageDeps } from './page-deps';
import { GG_COMPARE_MAX } from './compare/compare';
import { FICONS } from '../files-common/icons';
import type { GgView } from './state';
import {
  gitGraphFormatDate, gitGraphIcon, gitGraphPlainHash, gitGraphRefName, gitGraphRenderGraphSvg, gitGraphRowClasses,
} from './render';
import type { GgPillOptions } from './render';
import { Icon } from '../../ui/Icon';
import { GitGraphAvatar, gitGraphAvatarArrived } from './avatar';
import { GitGraphCompareButtons } from './compare/CompareButtons';
import { gitGraphDrawCount, gitGraphNotify, useGgDraw, useGitGraphTopic } from './root';
import { gitGraphLoadGraph, gitGraphStillActive } from './data';
import { gitGraphHandleDoubleClick, gitGraphOpenContextMenu } from './menu-ctx';
import { GgInlineDetails, gitGraphCloseDetails, gitGraphLinkifySubject, gitGraphOpenDetails } from './details';
import { listenOnBothWindows } from '../sidebar/owner-document';
import { usePainter } from '../../theme/react';

type GgBody = HTMLElement;

// --- Table header ---

export interface GgColumn {
  key: string;
  label: string;
  hideable: boolean;
  multiOnly?: boolean;
}

export const GG_COLUMNS: GgColumn[] = [
  // Only while several repositories are shown: the name of each row's repository, in its color.
  { key: 'repo', label: 'Repository', hideable: false, multiOnly: true },
  { key: 'graph', label: 'Graph', hideable: false },
  { key: 'description', label: 'Description', hideable: false },
  { key: 'date', label: 'Date', hideable: true },
  { key: 'author', label: 'Author', hideable: true },
  { key: 'commit', label: 'Commit', hideable: true },
];

export function GitGraphHeader({ state }: { state: GgState }) {
  const ctx = useGgDraw();
  // A column's width follows the drag (gitGraphStartColumnResize).
  useGitGraphTopic(state, 'columns');
  const multi = gitGraphIsMulti(state);
  const columns = GG_COLUMNS.filter(col => (!col.multiOnly || multi) && (!col.hideable || state.columns[col.key]));
  const onContextMenu = ctx ? (e: ReactMouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    gitGraphOpenContextMenu(ctx.project, ctx.state, ctx.body, e.currentTarget, { x: e.clientX, y: e.clientY });
  } : undefined;
  return (
    <div className="gg-thead" id="gg-thead" data-gg-kind="column-header" onContextMenu={onContextMenu}>
      <div className="gg-th gg-th-select" data-col="select"></div>
      {columns.map((col) => {
        const style: CSSProperties | undefined = state.columnWidths[col.key] ? { width: `${state.columnWidths[col.key]}px` } : undefined;
        const onPointerDown = ctx ? (e: ReactPointerEvent<HTMLSpanElement>) => gitGraphStartColumnResize(ctx.project, ctx.state, e, col.key) : undefined;
        return (
          <div key={col.key} className="gg-th" data-col={col.key} style={style}>
            {col.label}<span className="gg-col-resizer" data-col={col.key} onPointerDown={onPointerDown}></span>
          </div>
        );
      })}
    </div>
  );
}

/**
 * A drag of a column's edge: the column (and, for the graph and the
 * repositories, the table's width of it) follows the pointer; the widths are
 * saved when it is let go. The moves are heard on the document.
 */
export function gitGraphStartColumnResize(project: GgProject, state: GgState, e: ReactPointerEvent<HTMLElement> | PointerEvent, col: string): void {
  e.preventDefault();
  const handle = e.currentTarget as HTMLElement;
  const cell = handle.closest('.gg-th') as HTMLElement;
  const startX = e.clientX;
  const startWidth = cell.getBoundingClientRect().width;
  const onMove = (moveEvent: PointerEvent) => {
    state.columnWidths[col] = Math.max(30, startWidth + (moveEvent.clientX - startX));
    gitGraphNoteColumnDrag(state, col);
    // The header's cell and the table's --gg-graph-width / --gg-repo-col (GitGraphTableWrap) redraw.
    gitGraphNotify(state, 'columns');
  };
  let stopMove: () => void = () => {};
  let stopUp: () => void = () => {};
  const onUp = () => {
    stopMove();
    stopUp();
    gitGraphSaveUiPrefs(project.id, state);
    void pageDeps.gitGraphPatchRepoConfig(project, state, { columnWidths: { ...state.columnWidths } });
  };
  stopMove = listenOnBothWindows('document', 'pointermove', (event) => onMove(event as PointerEvent));
  stopUp = listenOnBothWindows('document', 'pointerup', () => onUp());
}

/** Columns dragged since the tab was drawn: the table's width of the graph follows a drag even before the graph is measured. */
const draggedColumns = new WeakMap<object, Set<string>>();

export function gitGraphNoteColumnDrag(state: GgState, col: string): void {
  let cols = draggedColumns.get(state);
  if (!cols) { cols = new Set(); draggedColumns.set(state, cols); }
  cols.add(col);
}

/** The columns dragged since the tab of `state` was drawn (undefined: none). */
export function gitGraphDraggedColumns(state: GgState): Set<string> | undefined {
  return draggedColumns.get(state);
}

/** The header's listeners are its component's own (GitGraphHeader): nothing to wire after a draw. */
export function gitGraphWireHeader(_project: GgProject, _state: GgState, _body: GgBody): void { /* React handlers */ }

// --- Rows ---

/** What the Repository column shows of one repository. */
export interface GgRepoMeta {
  name: string;
  color: string;
  title: string;
}

/** Which optional columns the rows draw (and, with several repositories, their names). */
export interface GgShowCols {
  date?: boolean;
  author?: boolean;
  commit?: boolean;
  repoMeta?: Record<string, GgRepoMeta>;
}

/** A command of the page's own scripts (git-repo-tabs.js): a global function, looked up when called. */

/** A row's Find mark (gitGraphApplyFindHighlight): one of the matches, or the current one. */
export type GgFindMark = 'match' | 'current';

/** What the rows draw of the tab's state besides each row: the ticks as at the draw and now, the Find marks. */
interface GgRowsLive {
  /** The ticks when the tab was drawn: a box's checked attribute (its live state follows `checked`). */
  drawnChecks?: ReadonlySet<string>;
  marks?: ReadonlyMap<number, GgFindMark>;
  /** The commit whose row flashes. */
  flash?: string | null;
  draw?: number;
}

/** The rows from `from` up to (not including) `to`, as the table draws them. */
export function GitGraphRowSegment({ state, showCols, from, to, live = {} }: { state: GgState; showCols: GgShowCols; from: number; to: number; live?: GgRowsLive }) {
  return <>{gitGraphRowElements(state, showCols, from, to, live)}</>;
}

/** The rows from `from` up to `to`, each keyed by its commit (a row stays the same element when the table is drawn again). */
function gitGraphRowElements(state: GgState, showCols: GgShowCols, from: number, to: number, live: GgRowsLive): ReactElement[] {
  const rows = state.rows;
  const out: ReactElement[] = [];
  for (let index = from; index < to; index++) {
    const row = rows[index];
    const checked = !!(state.checkedHashes && state.checkedHashes.has(row.hash));
    out.push(
      <GitGraphRowLive key={`row:${row.hash}`} row={row} layoutEntry={state.layout[index]} state={state} showCols={showCols} index={index}
        checked={checked} drawnChecked={live.drawnChecks ? live.drawnChecks.has(row.hash) : checked}
        findMark={live.marks ? live.marks.get(index) : undefined} flash={!!live.flash && live.flash === row.hash} draw={live.draw ?? 0} />,
    );
  }
  return out;
}

export function GitGraphNoRows() {
  return <div className="gg-empty-row">No commits yet.</div>;
}

/** The inline Commit Details open right under the row they belong to: the
 * commit's own row, or for a comparison the row clicked first. Only when that
 * row is no longer loaded do they fall to the end of the list. One list, keyed
 * by commit, so opening or closing the details moves no row. */
export function GitGraphRows({ project, state, live = {} }: { project: GgProject; state: GgState; live?: GgRowsLive }) {
  const showCols = useMemo(() => gitGraphShowCols(project, state),
    // A new draw reads the columns again (the rows' Find and tick redraws do not).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project, state, live.draw]);
  if (!state.rows.length) return <GitGraphNoRows />;
  const data = state.detailsLocation === 'inline' ? state.detailsData : null;
  const anchor = data ? (data.mode === 'compare' ? state.selectedHash : data.hash) : null;
  // The rows go up to the first one that is the anchor; the details come after it (once).
  const at = data ? state.rows.findIndex(row => row.hash === anchor) : -1;
  const rows = gitGraphRowElements(state, showCols, 0, state.rows.length, live);
  if (data) rows.splice(at < 0 ? rows.length : at + 1, 0, <GgInlineDetails key="details" state={state} />);
  return <>{rows}</>;
}

/** Which columns the rows show (with several repositories, the repositories' names and colors). */
export function gitGraphShowCols(project: GgProject, state: GgState): GgShowCols {
  const showCols: GgShowCols = { date: state.columns.date, author: state.columns.author, commit: state.columns.commit };
  if (gitGraphIsMulti(state)) showCols.repoMeta = gitGraphRepoMeta(project, state);
  return showCols;
}

/** The graph's <svg> over the rows (one for the whole table) and the height of its clip. */
export interface GgGraphClip {
  svg: string;
  height: string;
}

const clipSetters = new WeakMap<Element, (clip: GgGraphClip | null) => void>();

/** Each tab's Find marks: what gitGraphApplyFindHighlight marked since the tab was last drawn. */
const findMarks = new WeakMap<object, Map<number, GgFindMark>>();

/** The Find marks of the tab of `state` (a draw of the tab starts them again: gitGraphClearFindMarks). */
export function gitGraphFindMarks(state: GgState): Map<number, GgFindMark> {
  let marks = findMarks.get(state);
  if (!marks) { marks = new Map(); findMarks.set(state, marks); }
  return marks;
}

/** The row that flashes (H: the checked-out commit brought into view), in the tab's draw `draw`. */
const flashes = new WeakMap<object, { hash: string; draw: number }>();

/** Flashes the row at `index` for 900 ms (gg-flash), as long as the tab is not drawn again. */
export function gitGraphFlashRow(state: GgState, body: GgBody, index: number): void {
  const row = state.rows[index];
  if (!row) return;
  const flash = { hash: row.hash, draw: gitGraphDrawCount(body) };
  flashes.set(state, flash);
  gitGraphNotify(state, 'flash');
  setTimeout(() => {
    const now = flashes.get(state);
    if (!now || now.hash !== flash.hash || now.draw !== flash.draw) return;
    flashes.delete(state);
    gitGraphNotify(state, 'flash');
  }, 900);
}

/** A draw of the tab draws every row anew, without the marks of an earlier search step. */
export function gitGraphClearFindMarks(state: GgState): void {
  findMarks.get(state)?.clear();
}

/** The elements of the table a row's listeners act for: an element of the tab with a data-gg-kind, the innermost. */
function gitGraphKindTarget(e: ReactMouseEvent<HTMLElement>, kind: 'click' | 'contextmenu' | 'dblclick'): HTMLElement | null {
  const target = e.target as Element | null;
  const el = target && typeof target.closest === 'function' ? target.closest<HTMLElement>('[data-gg-kind]') : null;
  if (!el || !e.currentTarget.contains(el)) return null;
  // The inline record's own listeners take its files and links (details.tsx).
  if (kind === 'click' && el.matches('#gg-details-inline [data-gg-kind="file"], #gg-details-inline [data-gg-kind="link"][data-gg-hash]')) return null;
  if (kind === 'contextmenu' && el.matches('#gg-details-inline [data-gg-kind="file"], #gg-details-inline [data-gg-kind="link"][href]')) return null;
  return el;
}


/** The graph's SVG (gitGraphRenderGraphSvg) beside the rows, clipped to their height. */
export function GitGraphClip({ height, svg }: { height: string | number; svg: string }) {
  const painter = usePainter();
  return <div className="gg-graph-clip" style={{ height }} dangerouslySetInnerHTML={{ __html: painter.markup(svg) }} />;
}
/**
 * The rows, under the graph's clip once gitGraphMeasureGraph has measured them
 * (gitGraphSetGraphClip): drawing the clip leaves the rows as they are. The
 * rows' clicks, double-clicks and right-clicks are heard here, for the
 * innermost element with a data-gg-kind (a ref pill or a stash badge before
 * its row), each stopping there.
 */
export function GitGraphTBody({ project, state }: { project: GgProject; state: GgState }) {
  const ctx = useGgDraw();
  const draw = ctx ? ctx.draw : 0;
  // The ticks and the Find marks redraw the rows they change, without a draw of the tab.
  useGitGraphTopic(state, 'checks');
  useGitGraphTopic(state, 'find');
  useGitGraphTopic(state, 'flash');
  const [clip, setClip] = useState<{ clip: GgGraphClip; draw: number } | null>(null);
  const drawRef = useRef(draw);
  drawRef.current = draw;
  const hold = useCallback((el: HTMLDivElement | null) => {
    if (el) clipSetters.set(el, (next: GgGraphClip | null) => setClip(next ? { clip: next, draw: drawRef.current } : null));
  }, []);
  // The ticks as the draw found them: a box's checked attribute stays that until the next draw.
  const drawnChecks = useMemo(() => new Set(state.checkedHashes || []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state, draw]);
  const marks = new Map(gitGraphFindMarks(state));
  const flashing = flashes.get(state);
  const flash = flashing && flashing.draw === draw ? flashing.hash : null;
  // Read when the row is double-clicked, as the draw left them.
  const repo = (state.repositories || []).find(r => r.path === state.selectedRepo);
  const localBranchNames = new Set((((state.refs && state.refs.heads) || []) as { name: string }[]).map(h => h.name));
  const clickCtx = { projectId: project.id, repoPath: repo?.path as string, localBranchNames };

  const onClick = ctx ? (e: ReactMouseEvent<HTMLDivElement>) => {
    const el = gitGraphKindTarget(e, 'click');
    if (!el) return;
    // A pill or badge stops here: its row's click would replace what it opened.
    e.stopPropagation();
    // The first column ticks the row for Compare: it does not open it.
    if (gitGraphInSelectCell(e.target as Element | null)) { gitGraphToggleChecked(ctx.project, ctx.state, ctx.body, el.dataset.ggHash as string); return; }
    gitGraphHandleRowClick(ctx.project, ctx.state, ctx.body, el, e.nativeEvent);
  } : undefined;
  const onDoubleClick = ctx ? (e: ReactMouseEvent<HTMLDivElement>) => {
    const el = gitGraphKindTarget(e, 'dblclick');
    if (!el) return;
    e.stopPropagation();
    if (gitGraphInSelectCell(e.target as Element | null)) return;
    gitGraphHandleDoubleClick(ctx.project, ctx.state, ctx.body, el, clickCtx);
  } : undefined;
  const onContextMenu = ctx ? (e: ReactMouseEvent<HTMLDivElement>) => {
    const el = gitGraphKindTarget(e, 'contextmenu');
    if (!el) return;
    e.preventDefault();
    e.stopPropagation();
    gitGraphOpenContextMenu(ctx.project, ctx.state, ctx.body, el, { x: e.clientX, y: e.clientY });
  } : undefined;
  // The inline record's elements with a data-gg-kind get the tooltip of the commit they name, as the rows' did.
  const onMouseOver = ctx ? (e: ReactMouseEvent<HTMLDivElement>) => {
    const target = e.target as Element | null;
    const el = target && typeof target.closest === 'function' ? target.closest<HTMLElement>('#gg-details-inline [data-gg-kind]') : null;
    if (!el || !e.currentTarget.contains(el)) return;
    const from = e.relatedTarget as Node | null;
    if (from && el.contains(from)) return;
    gitGraphShowTooltip(el, ctx.state);
  } : undefined;
  return (
    <div className="gg-tbody" id="gg-tbody" ref={hold} onClick={onClick} onDoubleClick={onDoubleClick} onContextMenu={onContextMenu} onMouseOver={onMouseOver}>
      {clip && clip.draw === draw ? <GitGraphClip height={clip.clip.height} svg={clip.clip.svg} /> : null}
      <GitGraphRows project={project} state={state} live={{ drawnChecks, marks, flash, draw }} />
    </div>
  );
}

/** Draws the graph's clip at the top of the table's rows, before returning (nothing for a table that is not drawn by GitGraphTBody). */
export function gitGraphSetGraphClip(tbody: Element, clip: GgGraphClip | null): void {
  const set = clipSetters.get(tbody);
  if (set) flushSync(() => set(clip));
}

/** An attribute of the opening tag of an svg string. */
function svgAttribute(svg: string, name: string): string | null {
  const open = /^<svg\b[^>]*>/.exec(svg);
  const found = open ? new RegExp(`\\s${name}="([^"]*)"`).exec(open[0]) : null;
  return found ? found[1] : null;
}

/** { path: { name, color, title } } for the repositories of the History: what its Repository column shows. */
export function gitGraphRepoMeta(project: GgProject, state: GgState): Record<string, GgRepoMeta> {
  const repos = state.repositories || [];
  const colors = pageDeps.gitRepoColors(project as never, repos as never);
  const meta: Record<string, GgRepoMeta> = {};
  for (const repo of repos) {
    meta[repo.path] = {
      name: pageDeps.gitRepoTabLabel(repo as never) || repo.path,
      color: colors[(repo.colorKey as string | undefined) || repo.path] || '',
      title: repo.path,
    };
  }
  return meta;
}

/** A row's repository, by name: long names are cut, the color is what tells the repositories apart. */
export function GitGraphRepoCell({ meta }: { meta: GgRepoMeta | null | undefined }) {
  const painter = usePainter();
  if (!meta) return <div className="gg-cell gg-cell-repo"></div>;
  const style = meta.color ? painter.style({ '--repo-color': meta.color } as CSSProperties) : undefined;
  return <div className="gg-cell gg-cell-repo" title={meta.title || meta.name} style={style}>{meta.name}</div>;
}

export interface GitGraphRowProps {
  row: GgRow;
  layoutEntry?: GgLayoutEntry;
  state: GgState;
  showCols: GgShowCols;
  index: number;
  /** Ticked for Compare now (the row's class and its box); the state's by default. */
  checked?: boolean;
  /** Ticked when the tab was drawn (the box's checked attribute); `checked` by default. */
  drawnChecked?: boolean;
  findMark?: GgFindMark;
  /** The row flashes (gitGraphFlashRow). */
  flash?: boolean;
  /** The tab's draw: a tooltip shown by a hover lasts until the next one, as on the elements of a draw. */
  draw?: number;
}

/** The elements of a row that took the commit's tooltip by a hover since the tab was drawn (gitGraphShowTooltip). */
function useHoverTitles(draw: number | undefined): { hovered(key: string): boolean; enter(key: string): void } | null {
  const [hover, setHover] = useState<{ draw: number; keys: ReadonlySet<string> }>({ draw: -1, keys: new Set() });
  if (draw === undefined) return null;
  return {
    hovered: key => hover.draw === draw && hover.keys.has(key),
    enter: key => setHover((prev) => {
      if (prev.draw === draw && prev.keys.has(key)) return prev;
      const keys = new Set(prev.draw === draw ? prev.keys : []);
      keys.add(key);
      return { draw, keys };
    }),
  };
}

/** What a hover shows over a row, a ref pill or a stash badge (gitGraphShowTooltip). */
function gitGraphTooltipText(row: GgRow): string {
  return row.isHead ? 'HEAD — the currently checked-out commit' : (row.subject || '');
}

export function GitGraphRow({ row, state, showCols, index, checked: checkedProp, drawnChecked, findMark, flash, draw }: GitGraphRowProps) {
  // The row's own repository: its data is the state's with one shown, its slice with several.
  const view = gitGraphRowView(state, row.hash);
  const hover = useHoverTitles(draw);
  const box = useRef<HTMLInputElement | null>(null);
  const kind = row.kind === 'uncommitted' ? 'uncommitted' : (row.kind === 'stash' ? 'stash' : 'commit');
  const selected = row.hash === state.selectedHash || row.hash === state.compareHash;
  const checked = checkedProp ?? !!(state.checkedHashes && state.checkedHashes.has(row.hash));
  // The box's live state follows the ticks (gitGraphRefreshChecks), its attribute the draw.
  useLayoutEffect(() => { if (box.current && box.current.checked !== checked) box.current.checked = checked; });
  let classes = gitGraphRowClasses({ ...row, selected }, state) + (checked ? ' gg-row-checked' : '');
  if (findMark) classes += findMark === 'current' ? ' gg-find-match gg-find-current' : ' gg-find-match';
  if (flash) classes += ' gg-flash';
  const dateValue = state.dateType === 'commit' ? row.commitDate : row.authorDate;
  const dateText = kind === 'uncommitted' ? gitGraphFormatDate(new Date().toISOString(), state.dateFormat) : gitGraphFormatDate(dateValue, state.dateFormat);
  const avatar = kind === 'commit' && gitGraphAvatarsEnabled(state, view);
  const commitText = kind === 'uncommitted' ? '*' : (row.shortHash || (row.hash || '').slice(0, 8));
  const tooltip = hover ? gitGraphTooltipText(row) : '';
  const pills = kind === 'commit' || kind === 'stash'
    ? <GitGraphRefPills commit={row} opts={{ combineLocalAndRemote: state.combineLocalAndRemote, headBranchName: view.headBranchName as string | null | undefined }} hover={hover} tooltip={tooltip} />
    : null;
  const issueLinking = (view.repoConfig && view.repoConfig.issueLinking) as Parameters<typeof gitGraphLinkifySubject>[1];
  // The subject is markup of the details module (links to issues): it fills its span.
  const subject = <span className="gg-subject" dangerouslySetInnerHTML={{ __html: gitGraphLinkifySubject(row.subject || '', issueLinking) }} />;
  const stashBadge = kind === 'stash'
    ? <span className="gg-stash-badge" data-gg-kind="stash" data-gg-hash={row.hash} title={hover && hover.hovered('stash') ? tooltip : 'Stash'}
      onMouseEnter={hover ? () => hover.enter('stash') : undefined}>{`stash@{${row.stashIndex}}`}</span>
    : null;
  const description = <div className="gg-cell gg-cell-description">{pills}{stashBadge}{subject}</div>;
  let author: ReactElement | null = null;
  if (showCols.author) {
    author = kind === 'uncommitted'
      ? <div className="gg-cell gg-cell-author">*</div>
      : avatar
        ? <div className="gg-cell gg-cell-author"><GitGraphAvatar email={row.authorEmail} url={gitGraphAvatarUrlFor(state, row.authorEmail)} source={state} />{row.authorName || ''}</div>
        : <div className="gg-cell gg-cell-author">{row.authorName || ''}</div>;
  }
  return (
    <div className={classes} data-gg-kind={kind} data-gg-hash={row.hash} data-row-index={index}
      title={hover && hover.hovered('row') ? tooltip : undefined} onMouseEnter={hover ? () => hover.enter('row') : undefined}>
      <div className="gg-cell gg-cell-select" title="Select for Compare"><input ref={box} type="checkbox" className="gg-select-box" tabIndex={-1} aria-label="Select for Compare" defaultChecked={drawnChecked ?? checked} /></div>
      {showCols.repoMeta ? <GitGraphRepoCell meta={showCols.repoMeta[row.repoPath as string]} /> : null}
      <div className="gg-cell gg-cell-graph"></div>
      {description}
      {showCols.date ? <div className="gg-cell gg-cell-date">{dateText}</div> : null}
      {author}
      {showCols.commit ? <div className="gg-cell gg-cell-commit mono">{commitText}</div> : null}
    </div>
  );
}

/** A row drawn again only when the tab is, or when its ticks or Find mark change. */
const GitGraphRowLive = memo(GitGraphRow, (a, b) => a.row === b.row && a.layoutEntry === b.layoutEntry && a.state === b.state
  && a.showCols === b.showCols && a.index === b.index && a.checked === b.checked && a.drawnChecked === b.drawnChecked
  && a.findMark === b.findMark && a.flash === b.flash && a.draw === b.draw);

type GgRefEntry = string | { name?: string; [key: string]: unknown } | null | undefined;
interface GgRemoteRef { remote: string; name: string; [key: string]: unknown }

/**
 * A commit's ref pills (render.ts's gitGraphRenderRefPills as elements): its
 * local branches (each with the remote branch of the same name beside it when
 * local and remote are combined), the other remote branches, then its tags.
 */
export function GitGraphRefPills({ commit, opts = {}, hover = null, tooltip = '' }: {
  commit: GgRow;
  opts?: GgPillOptions;
  /** In a drawn row: a hover gives the pill the commit's tooltip (`tooltip`) until the next draw. */
  hover?: { hovered(key: string): boolean; enter(key: string): void } | null;
  tooltip?: string;
}) {
  const combine = opts.combineLocalAndRemote !== false;
  const refs = (commit.refs || { heads: [], remotes: [], tags: [] }) as { heads?: GgRefEntry[]; remotes?: GgRemoteRef[]; tags?: GgRefEntry[] };
  const remotes = refs.remotes || [];
  const pills: ReactElement[] = [];
  const usedRemotes = new Set<string>();
  const hash = commit.hash;
  const titleOf = (name: string): string => (hover && hover.hovered(`pill:${pills.length}`) ? tooltip : name);
  const enter = (key: number) => (hover ? () => hover.enter(`pill:${key}`) : undefined);

  for (const headEntry of refs.heads || []) {
    const name = gitGraphRefName(headEntry as Parameters<typeof gitGraphRefName>[0]);
    if (!name) continue;
    const isHead = !!commit.isHead && (opts.headBranchName ? name === opts.headBranchName : true);
    const matchingRemote = combine ? remotes.find(r => r.name === name && !usedRemotes.has(`${r.remote}/${r.name}`)) : null;
    pills.push(
      <span key={pills.length} className={`gg-pill gg-pill-local${isHead ? ' gg-pill-head' : ''}`} data-gg-kind="branch" data-gg-ref-name={name} data-gg-hash={hash}
        data-gg-ref-type={matchingRemote ? 'local' : undefined} title={titleOf(name)} onMouseEnter={enter(pills.length)}><Icon svg={gitGraphIcon('branch', 9)} /><span>{name}</span></span>,
    );
    if (matchingRemote) {
      usedRemotes.add(`${matchingRemote.remote}/${matchingRemote.name}`);
      pills.push(
        <span key={pills.length} className="gg-pill gg-pill-remote gg-pill-combined" data-gg-kind="remote-branch" data-gg-ref-name={matchingRemote.name}
          data-gg-remote={matchingRemote.remote} data-gg-ref-type="remote" data-gg-hash={hash} title={titleOf(`${matchingRemote.remote}/${matchingRemote.name}`)} onMouseEnter={enter(pills.length)}><span>{matchingRemote.remote}</span></span>,
      );
    }
  }

  for (const remote of remotes) {
    if (usedRemotes.has(`${remote.remote}/${remote.name}`)) continue;
    pills.push(
      <span key={pills.length} className="gg-pill gg-pill-remote" data-gg-kind="remote-branch" data-gg-ref-name={remote.name} data-gg-remote={remote.remote}
        data-gg-hash={hash} title={titleOf(`${remote.remote}/${remote.name}`)} onMouseEnter={enter(pills.length)}><span>{`${remote.remote}/${remote.name}`}</span></span>,
    );
  }

  for (const tagEntry of refs.tags || []) {
    const name = gitGraphRefName(tagEntry as Parameters<typeof gitGraphRefName>[0]);
    if (!name) continue;
    pills.push(
      <span key={pills.length} className="gg-pill gg-pill-tag" data-gg-kind="tag" data-gg-ref-name={name} data-gg-hash={hash} title={titleOf(name)} onMouseEnter={enter(pills.length)}><Icon svg={gitGraphIcon('tag', 9)} /><span>{name}</span></span>,
    );
  }
  return <>{pills}</>;
}

/** The table's measured graph width (--gg-graph-width): set by gitGraphRowsDrawn once the rows are on screen. */
const graphWidthSetters = new WeakMap<Element, (width: number | null) => void>();

/** Holds the setter of the graph width of the table wrapper `el` (GitGraphTableWrap). */
export function gitGraphHoldGraphWidth(el: Element, set: (width: number | null) => void): void {
  graphWidthSetters.set(el, set);
}

/**
 * What follows a draw of the rows (no listeners: the rows' are GitGraphTBody's):
 * the graph's <svg> measured against the rows on screen and drawn over them,
 * the graph column's width, and the avatars asked for.
 */
export function gitGraphRowsDrawn(project: GgProject, state: GgState, body: GgBody): void {
  const tbody = body.querySelector<HTMLElement>('#gg-tbody');
  if (!tbody) return;
  const graphColumns = tbody.querySelectorAll('.gg-cell-graph');
  if (graphColumns.length) {
    // One <svg> for the whole loaded window, absolutely positioned over
    // .gg-tbody (already `position: relative`) so it lines up with every
    // row's graph cell at once — each individual .gg-cell-graph stays an
    // empty placeholder that only reserves the column's width. Building a
    // second, separately-clipped copy of the full svg's markup per row
    // (every row repeating every other row's paths/circles) was O(rows²)
    // DOM nodes; this is O(rows).
    const rowY: number[] = [];
    let rowHeight = 0;
    tbody.querySelectorAll<HTMLElement>('.gg-row[data-row-index]').forEach((el) => {
      rowY[Number(el.dataset.rowIndex)] = el.offsetTop + el.offsetHeight / 2;
      rowHeight = rowHeight || el.offsetHeight;
    });
    const measured = rowY.length === state.rows.length && rowY.some(y => y > 0);
    const svg = gitGraphRenderGraphSvg(state.rows, state.layout, {
      style: state.graphStyle, uncommittedChangesStyle: state.uncommittedChangesStyle, palette: state.graphColours,
      rowY: measured ? rowY : null, height: measured ? tbody.scrollHeight : undefined, bendHeight: measured ? rowHeight : undefined,
    });
    // The clip (.gg-graph-clip) is decorative only: clicks and right-clicks fall through to the row underneath.
    gitGraphSetGraphClip(tbody, { svg, height: `${svgAttribute(svg, 'height')}px` });
    // The column fits the graph unless the user has resized it; either way the
    // clip keeps the lanes from ever drawing over the description text.
    const wrap = body.querySelector('.gg-table-wrap');
    const setWidth = wrap && graphWidthSetters.get(wrap);
    if (setWidth) flushSync(() => setWidth(Math.max(60, Number(svgAttribute(svg, 'width')) + 6)));
  }

  // Each avatar is asked for through a repository that has a commit of that author.
  const avatars = new Map<string, string | undefined>();
  for (const row of state.rows) {
    if (row.kind !== 'commit' || !row.authorEmail || avatars.has(row.authorEmail)) continue;
    if (gitGraphAvatarsEnabled(state, gitGraphRowView(state, row.hash))) avatars.set(row.authorEmail, row.repoPath);
  }
  avatars.forEach((repoPath, email) => gitGraphQueueAvatarFetch(project, state, body, email, repoPath));
}

/** The name the tab published for what follows a draw of the rows (it no longer adds listeners). */
export const gitGraphWireRows = gitGraphRowsDrawn;

/** Near the end of the table, the next commits load (unless the user turned it off): the table wrapper's scroll (GitGraphTableWrap). */
export function gitGraphScrollAutoLoad(project: GgProject, state: GgState, body: GgBody, wrap: HTMLElement): void {
  if (state.loadingMore || !state.hasMore) return;
  if (wrap.scrollTop + wrap.clientHeight >= wrap.scrollHeight - 80) {
    void gitGraphLoadGraph(project, state, body, { reset: false });
  }
}

/** The table's scroll is its wrapper's own handler (GitGraphTableWrap): nothing to bind after a draw. */
export function gitGraphBindScrollAutoLoad(_project: GgProject, _state: GgState, _body: GgBody): void { /* React handler */ }

// --- Avatars ---
//
// git-graph-render.js only turns an already-known URL into markup
// (gitGraphAvatarHtml); this file owns the actual fetch-and-cache, exactly
// like every other window.api call in this file.

/** `view`: the data of the repository the avatar is for (its slice), the state's own by default. */
export function gitGraphAvatarsEnabled(state: GgState, view: GgView = state): boolean {
  const repoOverride = view.repoConfig && view.repoConfig.fetchAvatars;
  if (repoOverride === true || repoOverride === false) return repoOverride;
  return !!state.globalFetchAvatars;
}

export function gitGraphAvatarUrlFor(state: GgState, email: string | null | undefined): string | null {
  if (!email || !state.avatarCache) return null;
  const key = email.trim().toLowerCase();
  return state.avatarCache.has(key) ? (state.avatarCache.get(key) as string | null) : null;
}

/** Fetches an avatar URL at most once per email per tab session, then every
 * avatar of that email on screen redraws itself (GitGraphAvatar) — cheaper and
 * less disruptive than a full gitGraphPaint() for what's normally a handful
 * of small image loads trickling in after the row/detail markup is already
 * on screen. */
export function gitGraphQueueAvatarFetch(project: GgProject, state: GgState, body: GgBody, email: string, repoPath?: string | null): void {
  if (!email) return;
  const key = email.trim().toLowerCase();
  if (!state.avatarCache) state.avatarCache = new Map();
  if (!state.avatarPending) state.avatarPending = new Set();
  if (state.avatarCache.has(key) || state.avatarPending.has(key)) return;
  const repo = (state.repositories || []).find(r => r.path === (repoPath || state.selectedRepo));
  if (!repo) return;
  state.avatarPending.add(key);
  gitGraphApi('getGitGraphAvatarUrl', project.id, repo.path, email).then((r) => {
    state.avatarPending.delete(key);
    const url = (r && r.ok && (r.url as string | undefined)) || null;
    state.avatarCache.set(key, url);
    if (!body.isConnected || !gitGraphStillActive(project)) return;
    gitGraphAvatarArrived(email);
  });
}

/**
 * Whether `ancestorHash` is a (possibly indirect) parent of `descendantHash`,
 * walking `.parents` through whichever commits are currently loaded — the
 * only history available client-side. A pseudo-row (Uncommitted, a stash)
 * has its own single-parent link into the real graph, so it walks the same
 * way as any real commit.
 */
export function gitGraphIsAncestor(rows: readonly GgRow[] | null | undefined, ancestorHash: string, descendantHash: string): boolean {
  const byHash = new Map((rows || []).map(r => [r.hash, r]));
  const seen = new Set<string>();
  const stack = [descendantHash];
  while (stack.length) {
    const current = stack.pop() as string;
    if (seen.has(current)) continue;
    seen.add(current);
    const row = byHash.get(current);
    if (!row) continue;
    for (const parentHash of row.parents || []) {
      if (parentHash === ancestorHash) return true;
      stack.push(parentHash);
    }
  }
  return false;
}

/** A click opens the commit's record; on the record already open it closes it,
 * and it stays closed. The second click of a double-click (which checks the
 * commit out) leaves the record as the first click made it. */
export function gitGraphHandleRowClick(project: GgProject, state: GgState, body: GgBody, el: HTMLElement, event: MouseEvent): void {
  const hash = el.dataset.ggHash;
  if (!hash) return;
  if (event && event.detail > 1) return;
  const row = state.rows.find(r => r.hash === hash);
  if ((event.ctrlKey || event.metaKey) && gitGraphCompareWithSelected(project, state, body, hash)) return;
  if (gitGraphIsOpenRecord(state, hash)) { gitGraphCloseDetails(project, state, body); return; }
  state.selectedHash = hash;
  state.compareHash = null;
  gitGraphOpenDetails(project, state, body, row);
}

/** Whether `hash` is the commit whose record is open (a comparison is not one commit's record). */
export function gitGraphIsOpenRecord(state: GgState, hash: string): boolean {
  const data = state.detailsData;
  return !!(data && data.mode === 'single' && data.hash === hash);
}

/** Compares `hash` with the selected commit (the one open, or the only one
 * ticked for Compare): Ctrl/Cmd+click and the right-click menu. The open
 * record closes and the comparison opens over the History, the same as for
 * ticked commits, the older of the two first. False when there is no other
 * commit selected. */
export function gitGraphCompareWithSelected(project: GgProject, state: GgState, body: GgBody, hash: string): boolean {
  const base = gitGraphCompareBase(state);
  if (!base || base.hash === hash) return false;
  const hashes = pageDeps.gitGraphCompareOrder(state.rows, [base.hash, hash]);
  if (hashes.length !== 2) return false;
  // Compare works within one repository.
  if (gitGraphMixedRepos(hashes)) return false;
  if (state.detailsData || state.selectedHash) gitGraphCloseDetails(project, state, body);
  const repo = gitGraphRowRepo(state, hashes[0]);
  pageDeps.gitGraphShowComparePopup(pageDeps.gitGraphCompareSpecFor(project.id, repo ? repo.path : state.selectedRepo, state.rows, hashes));
  return true;
}

/** The commit a two-commit comparison starts from: the open one, or else the
 * only one ticked. Null when there is none. */
export function gitGraphCompareBase(state: GgState): { hash: string; label: string } | null {
  let hash = state.selectedHash;
  if (!hash) {
    const ticked = pageDeps.gitGraphCompareOrder(state.rows, state.checkedHashes || []);
    if (ticked.length !== 1) return null;
    hash = ticked[0];
  }
  if (gitGraphPlainHash(hash) === '#uncommitted') return { hash, label: 'Uncommitted Changes' };
  const row = (state.rows || []).find(r => r.hash === hash);
  return { hash, label: (row && row.shortHash) || gitGraphPlainHash(hash).slice(0, 8) };
}

// --- The first column: commits ticked for Compare (git-graph-compare.js) ---

/** An entry of the menu the page's showContextMenu draws. */
export interface GgMenuItem {
  label?: string;
  icon?: string;
  head?: string;
  sep?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}

/**
 * The toolbar's "•••": Enable Selection shows the first column; then Select
 * All (the loaded commits, or the ones found while searching), Deselect All,
 * Invert Selection and Cancel Selection, which hides the column and unticks.
 */
export function gitGraphSelectionMenuItems(project: GgProject, state: GgState, body: GgBody): GgMenuItem[] {
  if (!state.selecting) {
    return [{ label: 'Enable Selection', icon: FICONS.select(14), onClick: () => gitGraphSetSelecting(project, state, body, true) }];
  }
  const count = gitGraphCheckedCount(state);
  const visible = pageDeps.gitGraphSelectAllHashes(state);
  return [
    { head: `${count} selected` },
    { label: 'Select All', onClick: () => { for (const hash of visible) state.checkedHashes.add(hash); gitGraphRefreshChecks(project, state, body); } },
    { label: 'Deselect All', disabled: !count, onClick: () => { state.checkedHashes.clear(); gitGraphRefreshChecks(project, state, body); } },
    {
      label: 'Invert Selection',
      onClick: () => {
        const was = new Set(state.checkedHashes);
        state.checkedHashes = new Set(visible.filter(hash => !was.has(hash)));
        gitGraphRefreshChecks(project, state, body);
      },
    },
    { sep: true },
    { label: 'Cancel Selection', onClick: () => gitGraphSetSelecting(project, state, body, false) },
  ];
}

/** Show or hide the first column; hiding it unticks every commit. */
export function gitGraphSetSelecting(project: GgProject, state: GgState, body: GgBody, on: boolean): void {
  state.selecting = !!on;
  if (!on) state.checkedHashes.clear();
  // The table's gg-no-select (GitGraphTableWrap) and the ticked count (GitGraphSelectedCount) redraw with the checks.
  gitGraphRefreshChecks(project, state, body);
}

export function gitGraphInSelectCell(target: Element | null | undefined): boolean {
  return !!(target && typeof target.closest === 'function' && target.closest('.gg-cell-select'));
}

/** The ticked commits that are still loaded. */
export function gitGraphCheckedCount(state: GgState): number {
  return pageDeps.gitGraphCompareOrder(state.rows, state.checkedHashes || []).length;
}

/** The toolbar's Compare buttons (the compare module's), redrawn with the ticks; their clicks are heard by the slot. */
export function GitGraphCompareSlot({ state }: { state: GgState }) {
  const ctx = useGgDraw();
  useGitGraphTopic(state, 'checks');
  const ticked = pageDeps.gitGraphCompareOrder(state.rows, state.checkedHashes || []);
  const onClick = ctx ? (e: ReactMouseEvent<HTMLSpanElement>) => {
    const target = e.target as Element | null;
    const button = target && typeof target.closest === 'function' ? target.closest('#gg-compare-btn, #gg-compare-window-btn') : null;
    if (button) gitGraphOpenCompare(ctx.project, ctx.state, { inWindow: button.id === 'gg-compare-window-btn' });
  } : undefined;
  return <span className="gg-compare-slot" id="gg-compare-slot" onClick={onClick}><GitGraphCompareButtons count={ticked.length} mixed={gitGraphMixedRepos(ticked)} /></span>;
}

/** "N selected" before the Selection button, while the first column is shown; redrawn with the ticks. */
export function GitGraphSelectedCount({ state }: { state: GgState }) {
  useGitGraphTopic(state, 'checks');
  return state.selecting ? <span className="gg-selected-count" id="gg-selected-count">{`${gitGraphCheckedCount(state)} selected`}</span> : null;
}

/** Ticks `hash` (or unticks it), without repainting the table. */
export function gitGraphToggleChecked(project: GgProject, state: GgState, body: GgBody, hash: string): void {
  if (!hash) return;
  if (state.checkedHashes.has(hash)) state.checkedHashes.delete(hash);
  else state.checkedHashes.add(hash);
  gitGraphRefreshChecks(project, state, body);
}

/** The ticks on the rows, and the toolbar's Clear and Compare, as the ticked commits now are: they redraw (GitGraphTBody, GitGraphCompareSlot, GitGraphSelectedCount, GitGraphTableWrap). */
export function gitGraphRefreshChecks(_project: GgProject, state: GgState, _body: GgBody): void {
  gitGraphNotify(state, 'checks');
}

/** The Compare buttons' clicks are the slot's own handler (GitGraphCompareSlot): nothing to wire after a draw. */
export function gitGraphWireCompareSlot(_project: GgProject, _state: GgState, _body: GgBody): void { /* React handler */ }

/** What Compare compares: the ticked commits, oldest first, with their names and titles. */
export interface GgCompareSpec {
  projectId: string;
  repoPath: string;
  hashes: string[];
  labels: unknown;
  subjects: unknown;
  [key: string]: unknown;
}

/** What Compare compares: the ticked commits, oldest first, with their names and titles. Null outside 2 to GG_COMPARE_MAX. */
export function gitGraphCompareSpec(project: GgProject, state: GgState): GgCompareSpec | null {
  const hashes = pageDeps.gitGraphCompareOrder(state.rows, state.checkedHashes || []);
  if (hashes.length < 2 || hashes.length > GG_COMPARE_MAX) return null;
  // Commits of several repositories cannot be compared.
  if (gitGraphMixedRepos(hashes)) return null;
  const repo = gitGraphRowRepo(state, hashes[0]);
  return pageDeps.gitGraphCompareSpecFor(project.id, repo ? repo.path : state.selectedRepo, state.rows, hashes) as unknown as GgCompareSpec;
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
  const row = state.rows.find(r => r.hash === hash);
  if (!row) return;
  el.title = row.isHead ? 'HEAD — the currently checked-out commit' : (row.subject || '');
}

export function gitGraphHideTooltip(): void { /* native title tooltip needs no teardown */ }
