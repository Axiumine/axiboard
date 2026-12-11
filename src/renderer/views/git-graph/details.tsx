// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph tab's Commit Details / Comparison panel (project-git-graph-view.js,
// lines 2148-2522): opening a record, its panel (inline among the rows or docked),
// the commit header, the file tree or list, and the file open under the commit's
// text. Every *Html builder of the legacy view is a component here with the same
// markup, drawn as a live React root (gitGraphDraw) into the panel, so the
// wire* functions attach their listeners to the elements of that draw. The
// *Html builders of the same names live in testing/git-graph/details-markup.tsx
// (the tests read the static markup of the components). Strings other modules
// build (the icons, the signature badge, the linkified body) go in as raw HTML
// on an element that holds only them, or as parsed elements (Icon) beside React
// siblings.
import { Fragment, type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactElement, type ReactNode } from 'react';
import { Icon } from '../../ui/Icon';
import { GitGraphAvatar, type GgAvatarSource } from './avatar';
import { GitGraphCodeReviewControls } from './settings/CodeReviewControls';
import type { SettingsState } from './settings/settings';
import { gitGraphDraw, gitGraphHostStyle, gitGraphUndraw, useGgDraw } from './root';
import { escapeAttr, escapeHtml } from './page-utils';
import type { GgBody, GgProject, GgRepo, GgRow, GgState } from './types';
import {
  gitGraphApi, gitGraphDetailsRepo, gitGraphDetailsView, gitGraphRepoName, gitGraphRowRepo,
} from './state';
import { pageDeps } from './page-deps';
import { gitGraphPaint, gitGraphDetailsKey } from './paint';
import { gitGraphAvatarsEnabled, gitGraphAvatarUrlFor, gitGraphQueueAvatarFetch } from './table';
import { gitGraphOpenContextMenu } from './menu-ctx';
import {
  gitGraphFileStatusGlyph, gitGraphFormatFullDate, gitGraphIcon,
  gitGraphPlainHash, gitGraphRenderMarkdownInline, gitGraphRepoKey, gitGraphSignatureBadgeHtml, gitGraphSplitKey,
} from './render';
import { gitGraphPlaceFileView, gitGraphOpenFileIn, gitGraphOpenFileWindow, gitGraphExpandOpenFile, gitGraphCloseOpenFile, gitGraphCloseDiffHost, type GgOpenFile } from './file-view';
import { GitChangesEmbedded } from '../git-changes/GitChangesView';

/** escapeHtml(x) of the legacy: nothing for null and undefined, else the text of x. */
const text = (value: unknown): string => (value == null ? '' : String(value));

// --- Shapes of the record the panel shows ---

export interface GgFileChange {
  path: string;
  oldPath?: string | null;
  status?: string | null;
  insertions?: number;
  deletions?: number;
  [key: string]: unknown;
}

export interface GgCommitDetail {
  hash: string;
  subject?: string;
  body?: string;
  parents?: string[];
  authorName?: string;
  authorEmail?: string;
  authorDate?: string;
  commitDate?: string;
  committerName?: string;
  signature?: unknown;
  [key: string]: unknown;
}

export interface GgDetailsData {
  mode?: string;
  hash?: string;
  kind?: string;
  fromHash?: string;
  toHash?: string;
  repoPath?: string;
  commit?: GgCommitDetail;
  files?: GgFileChange[];
  error?: string;
  [key: string]: unknown;
}

export interface GgFileListOpts {
  fileViewType?: string;
  compactFolders?: unknown;
  collapsedFolders?: Set<string>;
  codeReview?: { reviewedPaths: Set<string> } | null;
  lastViewedFilePath?: string | null;
  openFilePath?: string | null;
  name?: string;
  depth?: number;
}

interface GgTreeRow {
  kind: string;
  key: string;
  name: string;
  depth: number;
  count?: number;
  collapsed?: boolean;
  change?: GgFileChange;
}

interface GgIssueLinking {
  regex?: string;
  url?: string;
}

type GgConfigView = { repoConfig?: { showSignatureStatus?: unknown; issueLinking?: GgIssueLinking | null } | null; headHash?: string | null };
type GgDetailsResult = { ok?: boolean; error?: string; commit?: GgCommitDetail; files?: GgFileChange[] } | null | undefined;

const detailsOf = (state: GgState): GgDetailsData | null => state.detailsData as GgDetailsData | null;

// --- The file layout, opening and closing a record ---

/** The file layout every record opens in: the "File list layout" setting,
 * which is Tree unless changed there. Tree/List in the panel only switch the
 * record that is open. */
export function gitGraphDefaultFileView(state: GgState): string {
  return state.globalPrefs && state.globalPrefs.fileViewType === 'list' ? 'list' : 'tree';
}

export function gitGraphOpenDetails(project: GgProject, state: GgState, body: GgBody, row: GgRow | null | undefined): void {
  if (!row) return;
  // The record of a row of a History of several repositories remembers its
  // repository; git is asked with the plain hash and that repository's HEAD.
  const repo = gitGraphRowRepo(state, row.hash) as GgRepo;
  const own = gitGraphSplitKey(row.hash).tag ? { repoPath: repo.path } : {};
  const request = ++state.detailsRequest;
  state.detailsData = { mode: 'single', hash: row.hash, kind: row.kind, ...own };
  state.fileViewType = gitGraphDefaultFileView(state);
  state.lastViewedFilePath = null;
  state.openFile = null;
  state.detailsJustOpened = true;
  // The Uncommitted Changes open as the Changes of their repository
  // (GgUncommittedPanel), which reads them itself.
  if (row.kind === 'uncommitted') {
    state.detailsLoading = false;
    state.codeReview = null;
    gitGraphPaintDetailsOnly(project, state, body);
    return;
  }
  state.uncommittedMaximized = false;
  state.detailsLoading = true;
  pageDeps.gitGraphHydrateCodeReviewForDetails(state);
  gitGraphPaintDetailsOnly(project, state, body);
  const fetch = gitGraphApi('getGitGraphCommitDetail', project.id, repo.path, gitGraphPlainHash(row.hash)) as unknown as Promise<GgDetailsResult>;
  fetch.then((result) => {
    if (request !== state.detailsRequest) return;
    state.detailsLoading = false;
    if (result && result.ok) {
      state.detailsData = { mode: 'single', hash: row.hash, kind: row.kind, ...own, commit: result.commit, files: result.files || [] };
      if (result.commit && result.commit.authorEmail) gitGraphQueueAvatarFetch(project, state, body, result.commit.authorEmail, repo.path);
    } else {
      state.detailsData = { mode: 'single', hash: row.hash, kind: row.kind, ...own, error: (result && result.error) || 'Could not load commit details.' };
    }
    gitGraphPaintDetailsOnly(project, state, body);
  });
}

export function gitGraphOpenComparison(project: GgProject, state: GgState, body: GgBody, fromHash: string, toHash: string): void {
  const repo = gitGraphRowRepo(state, fromHash) as GgRepo;
  const own = gitGraphSplitKey(fromHash).tag ? { repoPath: repo.path } : {};
  const request = ++state.detailsRequest;
  state.uncommittedMaximized = false;
  state.detailsLoading = true;
  state.detailsData = { mode: 'compare', fromHash, toHash, ...own };
  state.fileViewType = gitGraphDefaultFileView(state);
  state.lastViewedFilePath = null;
  state.openFile = null;
  state.detailsJustOpened = true;
  pageDeps.gitGraphHydrateCodeReviewForDetails(state);
  gitGraphPaintDetailsOnly(project, state, body);
  const from = gitGraphPlainHash(fromHash);
  const to = gitGraphPlainHash(toHash);
  const toArg = to === '#uncommitted' ? null : to;
  (gitGraphApi('getGitGraphCompareDetail', project.id, repo.path, from === '#uncommitted' ? to : from, from === '#uncommitted' ? null : toArg) as unknown as Promise<GgDetailsResult>)
    .then((result) => {
      if (request !== state.detailsRequest) return;
      state.detailsLoading = false;
      if (result && result.ok) state.detailsData = { mode: 'compare', fromHash, toHash, ...own, files: result.files || [] };
      else state.detailsData = { mode: 'compare', fromHash, toHash, ...own, error: (result && result.error) || 'Could not load comparison.' };
      gitGraphPaintDetailsOnly(project, state, body);
    });
}

/** Inline, the panel sits among the rows, so painting it repaints the table:
 * that keeps the graph's lines measured around it, and the scroll position
 * where it was (a fresh table starts at the top). */
export function gitGraphPaintDetailsOnly(project: GgProject, state: GgState, body: GgBody): void {
  if (state.detailsLocation === 'docked') {
    const dock = body.querySelector<HTMLElement>('#gg-details-docked');
    if (dock) { gitGraphHostStyle(dock, { display: 'block' }); gitGraphRenderDetailsPanel(project, state, body); return; }
  }
  gitGraphPaint(project, state, body, { preserveScroll: true });
}

export function GgInlineDetails({ state }: { state: GgState }): ReactElement {
  return <div className="gg-details gg-details-inline" id="gg-details-inline"><GgDetailsBody state={state} /></div>;
}

export function gitGraphRenderDetailsPanel(project: GgProject, state: GgState, body: GgBody): void {
  // Inline, a new height (Tree/List, a folder folded) moves every row below.
  if (state.detailsLocation !== 'docked') { gitGraphPaintDetailsOnly(project, state, body); return; }
  const container = body.querySelector<HTMLElement>('#gg-details-docked');
  if (!container) return;
  // The elements of the last draw stay (the scroll of the files and of the
  // text, the open file's viewer in its slot); the parts listen through their
  // own handlers, reading the project, the state and the body from the draw.
  gitGraphDraw(container, <GgDetailsBody state={state} />, { keep: true, ctx: { project, state, body } });
  gitGraphDetailsDrawn(project, state, body, container);
  gitGraphMaybeAutoCenterDetails(state, container);
}

/** Brings the inline panel into view exactly once per open, when its details
 * have arrived (the "Loading…" placeholder is a fraction of their height), not
 * on every later repaint of an already-open panel: `state.detailsJustOpened`
 * is set by gitGraphOpenDetails/OpenComparison and cleared here. With
 * auto-center on, the clicked row and its panel are centered in the table, or
 * the row goes to the top if they are taller than the table; with it off, the
 * table only scrolls as far as it takes for the panel to show. Only the table
 * scrolls, never the tab around it. A docked panel is always in view. */
export function gitGraphMaybeAutoCenterDetails(state: GgState, container: HTMLElement | null): void {
  if (!state.detailsJustOpened || state.detailsLoading) return;
  state.detailsJustOpened = false;
  const wrap = container && typeof container.closest === 'function' ? container.closest<HTMLElement>('.gg-table-wrap') : null;
  if (!wrap || !container) return;
  const head = wrap.querySelector<HTMLElement>('.gg-thead');
  const headHeight = head ? head.offsetHeight : 0;
  const origin = wrap.getBoundingClientRect().top - wrap.scrollTop;
  const row = container.previousElementSibling;
  const top = (row && row.classList && row.classList.contains('gg-row') ? row : container).getBoundingClientRect().top - origin;
  const bottom = container.getBoundingClientRect().bottom - origin;
  const visible = wrap.clientHeight - headHeight;
  if (state.autoCenterDetails !== false) {
    const room = visible - (bottom - top);
    wrap.scrollTop = Math.max(0, top - headHeight - Math.max(0, room / 2));
  } else if (top - headHeight < wrap.scrollTop) {
    wrap.scrollTop = Math.max(0, top - headHeight);
  } else if (bottom > wrap.scrollTop + wrap.clientHeight) {
    wrap.scrollTop = Math.min(top - headHeight, bottom - wrap.clientHeight);
  }
}

// --- The panel ---

export function GgLoading(): ReactElement {
  return <div className="gg-loading"><span className="gg-loading-dot"></span>Loading…</div>;
}

export function GgDetailsDiffNone({ message }: { message: unknown }): ReactElement {
  return <div className="gg-details-diff-none">{text(message)}</div>;
}

const FILE_VIEW_BUTTON = 'gg-toggle-btn';

function GgFileViewToggle({ fileViewType }: { fileViewType: string }): ReactElement {
  const ctx = useGgDraw();
  // Only for the record that is open: the next one opens in the default view again.
  const choose = (view: string) => {
    if (!ctx) return;
    ctx.state.fileViewType = view;
    gitGraphRenderDetailsPanel(ctx.project, ctx.state, ctx.body);
  };
  return (
    <div className="gg-file-view-toggle">
      <button type="button" className={`${FILE_VIEW_BUTTON}${fileViewType !== 'list' ? ' active' : ''}`} data-view="tree" onClick={() => choose('tree')}>Tree</button>
      <button type="button" className={`${FILE_VIEW_BUTTON}${fileViewType === 'list' ? ' active' : ''}`} data-view="list" onClick={() => choose('list')}>List</button>
    </div>
  );
}

/** Whether the open record is the Uncommitted Changes row (not a comparison with it). */
export function gitGraphIsUncommittedOpen(state: GgState): boolean {
  const data = detailsOf(state);
  return !!data && data.mode === 'single' && data.kind === 'uncommitted';
}

/** The Uncommitted Changes over the whole History (the table hidden), or back among the rows. */
export function gitGraphToggleUncommittedMaximized(project: GgProject, state: GgState, body: GgBody, on = !state.uncommittedMaximized): void {
  if (!!state.uncommittedMaximized === on) return;
  if (on) {
    const wrap = body.querySelector<HTMLElement>('.gg-table-wrap');
    state.scrollBeforeMax = wrap ? wrap.scrollTop : null;
  }
  state.uncommittedMaximized = on;
  gitGraphPaint(project, state, body, { preserveScroll: true });
  // Docked, the panel goes back into its host below the table.
  if (!on && state.detailsLocation === 'docked') gitGraphPaintDetailsOnly(project, state, body);
  if (!on) {
    const wrap = body.querySelector<HTMLElement>('.gg-table-wrap');
    if (wrap && state.scrollBeforeMax != null) wrap.scrollTop = state.scrollBeforeMax;
    state.scrollBeforeMax = null;
  }
}

/** The Uncommitted Changes in a window of their own: the panel moves there, so it closes here. */
export function gitGraphOpenUncommittedWindow(project: GgProject, state: GgState, body: GgBody, repoPath: string): void {
  if (typeof window.api?.openGitChangesWindow !== 'function') return;
  void Promise.resolve(window.api.openGitChangesWindow(project.id, repoPath)).then((opened) => {
    if (opened && gitGraphIsUncommittedOpen(state)) gitGraphCloseDetails(project, state, body);
  });
}

/**
 * The record of the Uncommitted Changes row: the Changes of its repository
 * (GitChangesEmbedded: the lists with + and −, the diff staged by hunk or by
 * line, Commit, Refresh), with Expand over the History, a window of its own,
 * and × in its head.
 */
function GgUncommittedPanel({ state, data }: { state: GgState; data: GgDetailsData }): ReactElement | null {
  const ctx = useGgDraw();
  if (!ctx) return null;
  const repo = gitGraphRowRepo(state, data.hash as string) as GgRepo;
  if (!repo || !repo.path) return null;
  const maximized = !!state.uncommittedMaximized;
  const repoName = gitGraphRepoName(state, repo.path);
  const maxLabel = maximized ? 'Back among the commits' : 'Expand over the History';
  return (
    <div className={`gg-uncommitted${maximized ? ' is-maximized' : ''}`} id="gg-uncommitted">
      <div className="gg-uncommitted-head">
        <span className="gg-uncommitted-title">Uncommitted Changes</span>
        <span className="gg-uncommitted-repo mono" title={repo.path}>{repoName}</span>
        <span className="gg-details-diff-actions">
          <button type="button" className="gg-icon-btn" id="gg-uncommitted-max" title={maxLabel} aria-label={maxLabel} aria-pressed={maximized}
            onClick={() => gitGraphToggleUncommittedMaximized(ctx.project, ctx.state, ctx.body)}
            dangerouslySetInnerHTML={{ __html: gitGraphIcon(maximized ? 'restore' : 'maximize', 13) }} />
          <button type="button" className="gg-icon-btn" id="gg-uncommitted-window" title="Open in a window of its own" aria-label="Open in a window of its own"
            onClick={() => gitGraphOpenUncommittedWindow(ctx.project, ctx.state, ctx.body, repo.path)}
            dangerouslySetInnerHTML={{ __html: gitGraphIcon('popOut', 13) }} />
          <button type="button" className="gg-icon-btn gg-details-diff-close" id="gg-uncommitted-close" title="Close" aria-label="Close"
            onClick={() => gitGraphCloseDetails(ctx.project, ctx.state, ctx.body)}>×</button>
        </span>
      </div>
      <GitChangesEmbedded project={ctx.project as unknown as { id: string }} repoPath={repo.path} />
    </div>
  );
}

export function GgDetailsBody({ state }: { state: GgState }): ReactElement | null {
  const ctx = useGgDraw();
  const data = detailsOf(state);
  if (!data) return null;
  if (data.mode === 'single' && data.kind === 'uncommitted') return <GgUncommittedPanel state={state} data={data} />;
  if (state.detailsLoading) return <GgLoading />;
  if (data.error) return <div className="gg-error-state">{text(data.error)}</div>;
  const plain = (hash: unknown): string => String(gitGraphPlainHash(hash as string) || '').replace('#uncommitted', 'the working tree');
  const header = data.mode === 'compare'
    ? <div className="gg-details-header">Displaying all changes from <span className="mono">{plain(data.fromHash)}</span> to <span className="mono">{plain(data.toHash)}</span>.</div>
    : <GgSingleCommitHeader commit={data.commit} kind={data.kind} state={state} />;
  const files = data.files || [];
  const openFile = gitGraphOpenFileFor(state);
  // The files on the left, with Tree/List and Code Review in one bar on top;
  // on the right the commit's own text, and under it the file opened from the
  // list, filling the rest of the panel.
  return (
    <>
      <button type="button" className="gg-details-close" id="gg-details-close" onClick={() => { if (ctx) gitGraphCloseDetails(ctx.project, ctx.state, ctx.body); }}>×</button>
      <div className={`gg-details-grid${openFile ? ' gg-details-has-file' : ''}`}>
        <div className="gg-details-files">
          <div className="gg-details-files-bar">
            <GgFileViewToggle fileViewType={state.fileViewType} />
            <GitGraphCodeReviewControls state={state as unknown as SettingsState} />
          </div>
          <GgFileList
            files={files}
            opts={{
              fileViewType: state.fileViewType, compactFolders: state.compactFolders, collapsedFolders: state.collapsedFolders,
              codeReview: state.codeReview as GgFileListOpts['codeReview'], lastViewedFilePath: state.lastViewedFilePath, openFilePath: openFile ? openFile.path : null,
            }}
          />
        </div>
        <div className="gg-details-side">
          <div className="gg-details-text">{header}</div>
          {openFile ? <GgOpenFilePane file={openFile} /> : null}
        </div>
      </div>
    </>
  );
}

/** The file open in the record that is open now, or null. */
export function gitGraphOpenFileFor(state: GgState): GgOpenFile | null {
  const file = state.openFile as GgOpenFile | null;
  return file && file.detailsKey === gitGraphDetailsKey(state) ? file : null;
}

/** The note after a file's name, by how it was opened. */
const fileNote = (kind: unknown): string => (kind === 'revision' ? 'At this revision' : (kind === 'working' ? 'With the working file' : ''));

/** The file under the commit's text: its name, then Expand (over the window),
 * a window of its own and ×; its diff (or its content) fills the rest. */
export function GgOpenFilePane({ file }: { file: GgOpenFile }): ReactElement {
  const ctx = useGgDraw();
  const glyph = file.status ? gitGraphFileStatusGlyph(file.status) : '';
  const note = fileNote(file.kind);
  const renamed = file.oldPath && file.oldPath !== file.path ? `${file.oldPath} → ` : '';
  return (
    <div className="gg-details-diff" id="gg-details-diff">
      <div className="gg-details-diff-head">
        {glyph ? <span className={`gg-file-status gg-file-status-${text(file.status)}`}>{glyph}</span> : null}
        <span className="gg-details-diff-path mono" title={renamed + file.path}>{renamed + file.path}</span>
        {note ? <span className="gg-details-diff-note">{note}</span> : null}
        <span className="gg-details-diff-actions">
          <button type="button" className="gg-icon-btn" id="gg-file-expand" title="Expand over the window" aria-label="Expand over the window" onClick={() => { if (ctx) gitGraphExpandOpenFile(ctx.state); }} dangerouslySetInnerHTML={{ __html: gitGraphIcon('maximize', 13) }} />
          <button type="button" className="gg-icon-btn" id="gg-file-window" title="Open in a window of its own" aria-label="Open in a window of its own" onClick={() => { if (ctx) gitGraphOpenFileWindow(ctx.project, ctx.state); }} dangerouslySetInnerHTML={{ __html: gitGraphIcon('popOut', 13) }} />
          <button type="button" className="gg-icon-btn gg-details-diff-close" id="gg-file-close" title="Close the file" aria-label="Close the file" onClick={() => { if (ctx) gitGraphCloseOpenFile(ctx.project, ctx.state, ctx.body); }}>×</button>
        </span>
      </div>
      <div className="gg-inline-diff-body" id="gg-inline-diff-body"></div>
    </div>
  );
}

/** A file in a window of its own: its commit and subject, its name, and the slot of its diff. */
export function GgFileWindow({ file, spec }: { file: GgOpenFile; spec: { label?: string; subject?: string } }): ReactElement {
  const glyph = file.status ? gitGraphFileStatusGlyph(file.status) : '';
  const note = fileNote(file.kind);
  const renamed = file.oldPath && file.oldPath !== file.path ? `${file.oldPath} → ` : '';
  return (
    <div className="gg-file-in-window">
      <div className="gg-details-diff-head gg-file-window-head">
        {spec.label ? <span className="mono gg-file-window-commit">{spec.label}</span> : null}
        {spec.subject ? <span className="gg-file-window-subject" title={spec.subject}>{spec.subject}</span> : null}
        {glyph ? <span className={`gg-file-status gg-file-status-${text(file.status)}`}>{glyph}</span> : null}
        <span className="gg-details-diff-path mono" title={renamed + file.path}>{renamed + file.path}</span>
        {note ? <span className="gg-details-diff-note">{note}</span> : null}
      </div>
      <div className="gg-inline-diff-body" id="gg-file-window-body"></div>
    </div>
  );
}

/** The expanded file's overlay: its close button and the slot of the viewer (gitGraphEnsureDiffHost). */
export function GgDiffHost(): ReactElement {
  return (
    <>
      <button type="button" className="gg-details-close" onClick={() => gitGraphCloseDiffHost()}>×</button>
      <div className="gg-diff-host-content"></div>
    </>
  );
}

/** The menu of a link (its right click): the same for the subject's, the parents' and the body's. */
function useLinkMenu(): (e: ReactMouseEvent<HTMLElement>) => void {
  const ctx = useGgDraw();
  return (e) => {
    e.preventDefault();
    if (ctx) gitGraphOpenContextMenu(ctx.project, ctx.state, ctx.body, e.currentTarget, { x: e.clientX, y: e.clientY });
  };
}

/** The commit subject with the repository's Issue Regex matches as links (gitGraphLinkifySubject, as elements). */
export function GgLinkifiedSubject({ subject, issueLinking }: { subject: string; issueLinking?: GgIssueLinking | null }): ReactElement {
  const linkMenu = useLinkMenu();
  const value = subject || '';
  if (!issueLinking || !issueLinking.regex || !issueLinking.url) return <>{value}</>;
  let re: RegExp;
  try { re = new RegExp(issueLinking.regex, 'g'); } catch { return <>{value}</>; }
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(value))) {
    if (m[0] === '') { re.lastIndex += 1; continue; } // never loop forever on a zero-width match
    const url = issueLinking.url.replace(/\$([1-8])/g, (_, n: string) => (m![Number(n)] != null ? m![Number(n)] : ''));
    if (m.index > lastIndex) parts.push(value.slice(lastIndex, m.index));
    parts.push(<a key={parts.length} className="gg-link" data-gg-kind="link" href={url} target="_blank" rel="noopener" onContextMenu={linkMenu}>{m[0]}</a>);
    lastIndex = m.index + m[0].length;
  }
  if (lastIndex < value.length) parts.push(value.slice(lastIndex));
  return <>{parts}</>;
}

export function GgSingleCommitHeader({ commit, kind, state }: { commit: GgCommitDetail | undefined | null; kind?: string; state?: GgState | null }): ReactElement {
  const ctx = useGgDraw();
  const linkMenu = useLinkMenu();
  if (kind === 'uncommitted' || !commit) return <div className="gg-details-header">Working tree changes</div>;
  const parents = commit.parents || [];
  const openParent = (e: ReactMouseEvent<HTMLElement>, hash: string) => {
    e.preventDefault();
    if (!ctx) return;
    // The record names its parents by plain hash: with several repositories shown, the row is of the record's own.
    const data = detailsOf(ctx.state);
    const tag = gitGraphSplitKey(data && (data.hash || data.fromHash)).tag;
    const key = tag ? gitGraphRepoKey(tag, hash) : hash;
    const target = ctx.state.rows.find(r => r.hash === key);
    if (target) { ctx.state.selectedHash = target.hash; gitGraphOpenDetails(ctx.project, ctx.state, ctx.body, target); }
  };
  // The body's links are raw HTML (gitGraphLinkifyBody): their menu is heard here.
  const bodyMenu = (e: ReactMouseEvent<HTMLElement>) => {
    const link = (e.target as Element).closest('[data-gg-kind="link"][href]');
    if (!link || !e.currentTarget.contains(link)) return;
    e.preventDefault();
    if (ctx) gitGraphOpenContextMenu(ctx.project, ctx.state, ctx.body, link, { x: e.clientX, y: e.clientY });
  };
  const parentsContent: ReactNode = parents.length
    ? parents.map((p, i) => (
      <Fragment key={p}>{i > 0 ? ', ' : null}<a className="gg-link mono" data-gg-kind="link" data-gg-hash={p} href="#" onContextMenu={linkMenu} onClick={(e) => openParent(e, p)}>{p}</a></Fragment>
    ))
    : 'none (root commit)';
  const authorDate = gitGraphFormatFullDate(commit.authorDate);
  const commitDate = gitGraphFormatFullDate(commit.commitDate);
  const bothDates = commit.authorDate !== commit.commitDate;
  // The repository the record is of: its config says about signatures, issues, avatars.
  const view = state ? (gitGraphDetailsView(state) as GgConfigView | null) : null;
  const avatarsOn = state && gitGraphAvatarsEnabled(state, view as unknown as Parameters<typeof gitGraphAvatarsEnabled>[1]);
  const showSignature = view && view.repoConfig && view.repoConfig.showSignatureStatus;
  const signatureHtml = showSignature ? gitGraphSignatureBadgeHtml(commit.signature as Parameters<typeof gitGraphSignatureBadgeHtml>[0]) : '';
  const markdownOn = !state || state.markdownRendering !== false;
  const issueLinking = view && view.repoConfig && view.repoConfig.issueLinking;
  return (
    <>
      <div className="gg-detail-field"><span className="gg-detail-label">Commit:</span> <span className="mono">{text(commit.hash)}</span></div>
      <div className="gg-detail-field"><span className="gg-detail-label">Subject:</span> <GgLinkifiedSubject subject={commit.subject || ''} issueLinking={issueLinking} /></div>
      <div className="gg-detail-field"><span className="gg-detail-label">Parents:</span> {parentsContent}</div>
      <div className="gg-detail-field">
        <span className="gg-detail-label">Author:</span>{' '}
        {avatarsOn ? <GitGraphAvatar email={commit.authorEmail} url={gitGraphAvatarUrlFor(state as GgState, commit.authorEmail)} size={18} source={state as unknown as GgAvatarSource} /> : null}
        {text(commit.authorName)}{' <'}<a className="gg-link" href={`mailto:${text(commit.authorEmail)}`}>{text(commit.authorEmail)}</a>{'>'}
      </div>
      <div className="gg-detail-field">
        <span className="gg-detail-label">Date:</span> {text(authorDate)}
        {bothDates ? <>{' '}<span className="gg-detail-secondary">(committed {text(commitDate)})</span></> : null}
      </div>
      <div className="gg-detail-field"><span className="gg-detail-label">Committer:</span>{' '}{text(commit.committerName)}<Icon svg={signatureHtml} /></div>
      <div className="gg-detail-body" onContextMenu={bodyMenu} dangerouslySetInnerHTML={{ __html: gitGraphLinkifyBody(commit.body || '', markdownOn) }} />
    </>
  );
}

/**
 * Wraps every substring of `subject` that matches the repo's configured
 * Issue Regex in a clickable link to the built issue URL — the same
 * substitution gitGraphBuildIssueUrl (git-graph-menus.js) does for a whole
 * branch name, just applied in place at each match's own position instead of
 * requiring the whole string to match. Used everywhere a commit subject is
 * shown (the graph row and the Commit Details header), per Issue Linking's
 * own documented scope.
 */
export function gitGraphLinkifySubject(subject: string, issueLinking?: GgIssueLinking | null): string {
  const value = subject || '';
  if (!issueLinking || !issueLinking.regex || !issueLinking.url) return escapeHtml(value);
  let re: RegExp;
  try { re = new RegExp(issueLinking.regex, 'g'); } catch { return escapeHtml(value); }
  let result = '';
  let lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(value))) {
    if (m[0] === '') { re.lastIndex += 1; continue; } // never loop forever on a zero-width match
    const url = issueLinking.url.replace(/\$([1-8])/g, (_, n: string) => (m![Number(n)] != null ? m![Number(n)] : ''));
    result += escapeHtml(value.slice(lastIndex, m.index));
    result += `<a class="gg-link" data-gg-kind="link" href="${escapeAttr(url)}" target="_blank" rel="noopener">${escapeHtml(m[0])}</a>`;
    lastIndex = m.index + m[0].length;
  }
  result += escapeHtml(value.slice(lastIndex));
  return result;
}

export function gitGraphLinkifyBody(body: string, markdownEnabled?: boolean): string {
  let escaped = escapeHtml(body);
  if (markdownEnabled) escaped = gitGraphRenderMarkdownInline(escaped);
  return escaped
    .replace(/\n/g, '<br>')
    // Excludes '"'/"'" from the match itself (on top of the '<' escapeHtml
    // already turned into an entity): a commit body is attacker-controlled
    // text, and without this a quote character could close the href
    // attribute early and start a new, live one (e.g. an onmouseover=...)
    // right where the match ends. The matched text has already been through
    // escapeHtml above, so once quotes can't appear in it, it's already
    // fully safe to drop straight into this attribute.
    .replace(/https?:\/\/[^\s<>"']+/g, (url) => `<a class="gg-link" data-gg-kind="link" href="${url}" target="_blank" rel="noopener">${url}</a>`);
}

// --- The files of the record ---

// Reuses #98's tree builder (buildGitChangeTree/gitTreeRows from
// project-git-view.js) for the commit-details file tree rather than a
// second tree implementation.
export function GgFileList({ files, opts }: { files: GgFileChange[]; opts: GgFileListOpts }): ReactElement {
  if (!files.length) return <div className="gg-empty-row">No files changed.</div>;
  if (opts.fileViewType === 'list') {
    const keys = uniqueKeys(files.map(f => f.path));
    return <div className="gg-file-flat-list">{files.map((f, i) => <GgFileRow key={keys[i]} file={f} opts={{ ...opts, name: f.path }} />)}</div>;
  }
  const tree = pageDeps.buildGitChangeTree(files);
  const rows = pageDeps.gitTreeRows(tree, opts.collapsedFolders || new Set(), '');
  const keys = uniqueKeys(rows.map(row => (row.kind === 'folder' ? `d:${row.key}` : `f:${(row.change as GgFileChange).path}`)));
  return (
    <div className="gg-file-tree">
      {rows.map((row, i) => (row.kind === 'folder'
        ? <GgFolderRow key={keys[i]} row={row} />
        : <GgFileRow key={keys[i]} file={row.change as GgFileChange} opts={{ ...opts, name: row.name, depth: row.depth }} />))}
    </div>
  );
}

/** A key per item that stays with the item between draws (its path or folder), made unique when two share one. */
function uniqueKeys(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((name) => {
    const n = seen.get(name) || 0;
    seen.set(name, n + 1);
    return n ? `${name}\n${n}` : name;
  });
}

/** A custom property in an inline style, as `style="--depth:2"`. */
const depthStyle = (depth: number): CSSProperties => ({ '--depth': depth } as CSSProperties);

export function GgFolderRow({ row }: { row: GgTreeRow }): ReactElement {
  const ctx = useGgDraw();
  const fold = () => {
    if (!ctx) return;
    const { state } = ctx;
    if (state.collapsedFolders.has(row.key)) state.collapsedFolders.delete(row.key); else state.collapsedFolders.add(row.key);
    gitGraphRenderDetailsPanel(ctx.project, state, ctx.body);
  };
  return (
    <button type="button" className="gg-tree-folder" data-gg-folder-key={row.key} style={depthStyle(row.depth)} onClick={fold}>
      <span className="gg-tree-folder-chevron" dangerouslySetInnerHTML={{ __html: gitGraphIcon(row.collapsed ? 'chevronRight' : 'chevronDown', 11) }} />
      <Icon svg={gitGraphIcon('folder', 12)} />
      <span className="gg-tree-folder-name mono">{row.name}</span>
      {row.count ? <span className="gg-tree-folder-count">{row.count}</span> : null}
    </button>
  );
}

/** `opts.codeReview` (`{key, reviewedPaths: Set}` or null/undefined) drives
 * the "still needs review" bold styling. Every file shows its A/M/D/R/U
 * letter, as in the Changes view. */
export function GgFileRow({ file, opts = {} }: { file: GgFileChange; opts?: GgFileListOpts }): ReactElement {
  const ctx = useGgDraw();
  const depth = opts.depth || 0;
  const codeReview = opts.codeReview;
  const reviewed = !!(codeReview && codeReview.reviewedPaths.has(file.path));
  const rowClass = (codeReview && !reviewed ? ' gg-file-unreviewed' : '') + (opts.openFilePath === file.path ? ' gg-file-row-open' : '');
  const eye = opts.lastViewedFilePath === file.path ? <span className="gg-file-eye" title="Most recently viewed">◉</span> : null;
  const glyph = gitGraphFileStatusGlyph(file.status as string);
  return (
    <div
      className={`gg-file-row${rowClass}`} data-gg-kind="file" data-gg-file-path={file.path} style={depthStyle(depth)}
      onClick={() => { if (ctx) gitGraphOpenFileDiff(ctx.project, ctx.state, ctx.body, gitGraphDetailsRepo(ctx.state) as GgRepo, file.path); }}
      onContextMenu={(e) => {
        e.preventDefault();
        if (ctx) gitGraphOpenContextMenu(ctx.project, ctx.state, ctx.body, e.currentTarget, { x: e.clientX, y: e.clientY });
      }}
    >
      <span className={`gg-file-status gg-file-status-${text(file.status)}`}>{glyph}</span>
      <span className="gg-file-name mono">{opts.name || file.path}</span>
      {eye}
      <GgDiffStat file={file} />
    </div>
  );
}

/** The +added / -removed counts of a file (gitGraphDiffStatHtml, as elements). */
function GgDiffStat({ file }: { file: GgFileChange }): ReactElement | null {
  const parts: ReactElement[] = [];
  if (file.insertions) parts.push(<span key="add" className="gg-diffstat-add">{`+${file.insertions}`}</span>);
  if (file.deletions) parts.push(<span key="del" className="gg-diffstat-del">{`-${file.deletions}`}</span>);
  if (!parts.length) return null;
  return <span className="gg-diffstat">{parts.length === 2 ? <>{parts[0]}{' '}{parts[1]}</> : parts}</span>;
}

// --- After the details are on screen ---

/**
 * What still has to happen once the details are drawn (docked by
 * gitGraphRenderDetailsPanel, inline by the tab): the open file's viewer goes
 * in its slot, as it was or built, since CodeMirror's host stays imperative.
 * The listeners are the components' own handlers (useGgDraw), not wired here.
 */
export function gitGraphDetailsDrawn(_project: GgProject, state: GgState, _body: GgBody, container: HTMLElement): void {
  if (!gitGraphOpenFileFor(state)) { state.keptFileView = null; return; }
  gitGraphPlaceFileView(container, state);
}

/** Kept under the legacy name: the listeners are handlers of the components now, so only the part after the draw is left. */
export function gitGraphWireDetailsPanel(project: GgProject, state: GgState, body: GgBody, container: HTMLElement): void {
  gitGraphDetailsDrawn(project, state, body, container);
}

/** Kept under the legacy name (see gitGraphWireDetailsPanel): the open file's viewer back in its place. */
export function gitGraphWireOpenFile(project: GgProject, state: GgState, body: GgBody, container: HTMLElement): void {
  gitGraphDetailsDrawn(project, state, body, container);
}

export function gitGraphCloseDetails(project: GgProject, state: GgState, body: GgBody): void {
  const wasMaximized = !!state.uncommittedMaximized;
  state.uncommittedMaximized = false;
  state.detailsData = null;
  state.selectedHash = null;
  state.compareHash = null;
  state.codeReview = null;
  state.lastViewedFilePath = null;
  state.openFile = null;
  const dock = body.querySelector<HTMLElement>('#gg-details-docked');
  // The docked panel is empty once the record is closed (its root lets go of its content).
  if (dock) { gitGraphHostStyle(dock, { display: 'none' }); gitGraphUndraw(dock); }
  gitGraphPaint(project, state, body, { preserveScroll: true });
  if (wasMaximized) {
    const wrap = body.querySelector<HTMLElement>('.gg-table-wrap');
    if (wrap && state.scrollBeforeMax != null) wrap.scrollTop = state.scrollBeforeMax;
    state.scrollBeforeMax = null;
  }
}

/** A file clicked in the record, or "View Diff" / "View Diff with Working File"
 * from its menu: its diff opens in the record, under the commit's text. */
export function gitGraphOpenFileDiff(project: GgProject, state: GgState, body: GgBody, repo: GgRepo, filePath: string, opts: { forceWorkingTree?: boolean } = {}): GgOpenFile | null {
  return gitGraphOpenFileIn(project, state, body, repo, filePath, opts.forceWorkingTree ? 'working' : 'diff');
}

/** "View File at this Revision" (file-menu item): the file as it is in the record's commit, in the same place. */
export function gitGraphViewFileAtRevision(project: GgProject, state: GgState, body: GgBody, repo: GgRepo, file: { path: string } | null | undefined): GgOpenFile | null {
  return gitGraphOpenFileIn(project, state, body, repo, file && file.path, 'revision');
}
