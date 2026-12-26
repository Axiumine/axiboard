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
import type { MouseEvent as ReactMouseEvent, ReactElement } from 'react';
import { GitGraphAvatar } from './avatar';
import { GitGraphCodeReviewControls } from './settings/CodeReviewControls';
import { gitGraphDraw, gitGraphHostStyle, gitGraphUndraw, useGgDraw } from './root';
import { closestFrom, issueUrlOf } from './view-values';
import { escapeAttr, escapeHtml } from './page-utils';
import { present } from '../../../common/present';
import type { GgApiResult, GgBody, GgCommitDetail, GgDetailsData, GgFileChange, GgOpenFile, GgProject, GgRepo, GgRow, GgState } from './types';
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
import { dropKeptFileView, gitGraphPlaceFileView, gitGraphOpenFileIn, gitGraphOpenFileWindow, gitGraphExpandOpenFile, gitGraphCloseOpenFile, gitGraphCloseDiffHost } from './file-view';
import { GitChangesEmbedded } from '../git-changes/GitChangesView';
import { GgFileRowView, GgFolderRowView, uniqueKeys, type GgFileListOpts, type GgTreeRow } from './details-file-rows';
import {
  GgCommitPeople, GgDiffHostView, GgFileViewButtons, GgFileWindowView, GgOpenFileView, GgParentLinks, GgRecordGrid, GgSubjectLinks, GgUncommittedView,
  type GgIssueLinking,
} from './details-parts';
import { gitGraphMaybeAutoCenterDetails } from './details-scroll';

export { gitGraphMaybeAutoCenterDetails };

// --- Shapes of the record the panel shows ---

/** escapeHtml(x) of the legacy: nothing for null and undefined, else the text of x. */
const text = (value: unknown): string => (value == null ? '' : String(value));

const detailsOf = (state: GgState): GgDetailsData | null => state.detailsData;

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
  const found = gitGraphRowRepo(state, row.hash);
  const repoPath = (): string => present(found, 'repository of the row').path;
  const own: { repoPath?: string } = gitGraphSplitKey(row.hash).tag ? { repoPath: repoPath() } : {};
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
  gitGraphApi('getGitGraphCommitDetail', project.id, repoPath(), gitGraphPlainHash(row.hash)).then((result: GgApiResult | null | undefined) => {
    if (request !== state.detailsRequest) return;
    state.detailsLoading = false;
    if (result && result.ok) {
      state.detailsData = { mode: 'single', hash: row.hash, kind: row.kind, ...own, commit: result.commit, files: result.files || [] };
      if (result.commit && result.commit.authorEmail) gitGraphQueueAvatarFetch(project, state, body, result.commit.authorEmail, repoPath());
    } else {
      state.detailsData = { mode: 'single', hash: row.hash, kind: row.kind, ...own, error: (result && result.error) || 'Could not load commit details.' };
    }
    gitGraphPaintDetailsOnly(project, state, body);
  });
}

export function gitGraphOpenComparison(project: GgProject, state: GgState, body: GgBody, { fromHash, toHash }: { fromHash: string; toHash: string }): void {
  const repo = present(gitGraphRowRepo(state, fromHash), 'repository of the row');
  const own: { repoPath?: string } = gitGraphSplitKey(fromHash).tag ? { repoPath: repo.path } : {};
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
  gitGraphApi('getGitGraphCompareDetail', project.id, repo.path, from === '#uncommitted' ? to : from, from === '#uncommitted' ? null : toArg)
    .then((result: GgApiResult | null | undefined) => {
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

// --- The panel ---

export function GgLoading(): ReactElement {
  return <div className="gg-loading"><span className="gg-loading-dot"></span>Loading…</div>;
}

export function GgDetailsDiffNone({ message }: { message: unknown }): ReactElement {
  return <div className="gg-details-diff-none">{text(message)}</div>;
}

function GgFileViewToggle({ fileViewType }: { fileViewType: string }): ReactElement {
  const ctx = useGgDraw();
  // Only for the record that is open: the next one opens in the default view again.
  const choose = (view: string) => {
    if (!ctx) return;
    ctx.state.fileViewType = view;
    gitGraphRenderDetailsPanel(ctx.project, ctx.state, ctx.body);
  };
  return <GgFileViewButtons fileViewType={fileViewType} onChoose={choose} />;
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
  const repo = gitGraphRowRepo(state, String(data.hash));
  if (!repo || !repo.path) return null;
  return (
    <GgUncommittedView
      repoPath={repo.path} repoName={gitGraphRepoName(state, repo.path)} maximized={!!state.uncommittedMaximized}
      maximizeIcon={gitGraphIcon(state.uncommittedMaximized ? 'restore' : 'maximize', 13)} windowIcon={gitGraphIcon('popOut', 13)}
      onMaximize={() => gitGraphToggleUncommittedMaximized(ctx.project, ctx.state, ctx.body)}
      onWindow={() => gitGraphOpenUncommittedWindow(ctx.project, ctx.state, ctx.body, repo.path)}
      onClose={() => gitGraphCloseDetails(ctx.project, ctx.state, ctx.body)}
    >
      <GitChangesEmbedded project={ctx.project} repoPath={repo.path} />
    </GgUncommittedView>
  );
}

export function GgDetailsBody({ state }: { state: GgState }): ReactElement | null {
  const ctx = useGgDraw();
  const data = detailsOf(state);
  if (!data) return null;
  if (data.mode === 'single' && data.kind === 'uncommitted') return <GgUncommittedPanel state={state} data={data} />;
  if (state.detailsLoading) return <GgLoading />;
  if (data.error) return <div className="gg-error-state">{text(data.error)}</div>;
  const plain = (hash: string | undefined): string => (gitGraphPlainHash(hash) || '').replace('#uncommitted', 'the working tree');
  const header = data.mode === 'compare'
    ? <div className="gg-details-header">Displaying all changes from <span className="mono">{plain(data.fromHash)}</span> to <span className="mono">{plain(data.toHash)}</span>.</div>
    : <GgSingleCommitHeader commit={data.commit} kind={data.kind} state={state} />;
  const files = data.files || [];
  const openFile = gitGraphOpenFileFor(state);
  return (
    <GgRecordGrid
      onClose={() => { if (ctx) gitGraphCloseDetails(ctx.project, ctx.state, ctx.body); }}
      bar={<><GgFileViewToggle fileViewType={state.fileViewType} /><GitGraphCodeReviewControls state={state} /></>}
      files={(
        <GgFileList
          files={files}
          opts={{
            fileViewType: state.fileViewType, compactFolders: state.compactFolders, collapsedFolders: state.collapsedFolders,
            codeReview: state.codeReview, lastViewedFilePath: state.lastViewedFilePath, openFilePath: openFile ? openFile.path : null,
          }}
        />
      )}
      header={header}
      file={openFile ? <GgOpenFilePane file={openFile} /> : null}
    />
  );
}

/** The file open in the record that is open now, or null. */
export function gitGraphOpenFileFor(state: GgState): GgOpenFile | null {
  const file = state.openFile;
  return file && file.detailsKey === gitGraphDetailsKey(state) ? file : null;
}

/** The file under the commit's text: its name, then Expand (over the window),
 * a window of its own and ×; its diff (or its content) fills the rest. */
export function GgOpenFilePane({ file }: { file: GgOpenFile }): ReactElement {
  const ctx = useGgDraw();
  return (
    <GgOpenFileView
      file={file} status={text(file.status)} glyph={file.status ? gitGraphFileStatusGlyph(file.status) : ''}
      expandIcon={gitGraphIcon('maximize', 13)} windowIcon={gitGraphIcon('popOut', 13)}
      onExpand={() => { if (ctx) gitGraphExpandOpenFile(ctx.state); }}
      onWindow={() => { if (ctx) gitGraphOpenFileWindow(ctx.project, ctx.state); }}
      onClose={() => { if (ctx) gitGraphCloseOpenFile(ctx.project, ctx.state, ctx.body); }}
    />
  );
}

/** A file in a window of its own: its commit and subject, its name, and the slot of its diff. */
export function GgFileWindow({ file, spec }: { file: GgOpenFile; spec: { label?: string; subject?: string } }): ReactElement {
  return <GgFileWindowView file={file} spec={spec} status={text(file.status)} glyph={file.status ? gitGraphFileStatusGlyph(file.status) : ''} />;
}

/** The expanded file's overlay: its close button and the slot of the viewer (gitGraphEnsureDiffHost). */
export function GgDiffHost(): ReactElement {
  return <GgDiffHostView onClose={() => gitGraphCloseDiffHost()} />;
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
  return <GgSubjectLinks value={value} re={re} url={issueLinking.url} onLinkMenu={linkMenu} />;
}

/** A parent clicked in the record: its row opens, when the History holds it. */
function gitGraphOpenParent(project: GgProject, state: GgState, body: GgBody, hash: string): void {
  // The record names its parents by plain hash: with several repositories shown, the row is of the record's own.
  const data = detailsOf(state);
  const tag = gitGraphSplitKey(data && (data.hash || data.fromHash)).tag;
  const key = tag ? gitGraphRepoKey(tag, hash) : hash;
  const target = state.rows.find(r => r.hash === key);
  if (target) { state.selectedHash = target.hash; gitGraphOpenDetails(project, state, body, target); }
}

export function GgSingleCommitHeader({ commit, kind, state }: { commit: GgCommitDetail | undefined | null; kind?: string; state?: GgState | null }): ReactElement {
  const ctx = useGgDraw();
  const linkMenu = useLinkMenu();
  if (kind === 'uncommitted' || !commit) return <div className="gg-details-header">Working tree changes</div>;
  const parents = commit.parents || [];
  const openParent = (e: ReactMouseEvent<HTMLElement>, hash: string) => {
    e.preventDefault();
    if (ctx) gitGraphOpenParent(ctx.project, ctx.state, ctx.body, hash);
  };
  // The body's links are raw HTML (gitGraphLinkifyBody): their menu is heard here.
  const bodyMenu = (e: ReactMouseEvent<HTMLElement>) => {
    const link = closestFrom(e.target, '[data-gg-kind="link"][href]');
    if (!link || !e.currentTarget.contains(link)) return;
    e.preventDefault();
    if (ctx) gitGraphOpenContextMenu(ctx.project, ctx.state, ctx.body, link, { x: e.clientX, y: e.clientY });
  };
  const authorDate = gitGraphFormatFullDate(commit.authorDate);
  const commitDate = gitGraphFormatFullDate(commit.commitDate);
  const bothDates = commit.authorDate !== commit.commitDate;
  // The repository the record is of: its config says about signatures, issues, avatars.
  const view = state ? gitGraphDetailsView(state) : null;
  const avatarsOn = state && view && gitGraphAvatarsEnabled(state, view);
  const showSignature = view && view.repoConfig && view.repoConfig.showSignatureStatus;
  const signatureHtml = showSignature ? gitGraphSignatureBadgeHtml(commit.signature) : '';
  const markdownOn = !state || state.markdownRendering !== false;
  const issueLinking = view && view.repoConfig && view.repoConfig.issueLinking;
  return (
    <>
      <div className="gg-detail-field"><span className="gg-detail-label">Commit:</span> <span className="mono">{text(commit.hash)}</span></div>
      <div className="gg-detail-field"><span className="gg-detail-label">Subject:</span> <GgLinkifiedSubject subject={commit.subject || ''} issueLinking={issueLinking} /></div>
      <div className="gg-detail-field"><span className="gg-detail-label">Parents:</span> <GgParentLinks parents={parents} onMenu={linkMenu} onOpen={openParent} /></div>
      <GgCommitPeople
        authorName={text(commit.authorName)} authorEmail={text(commit.authorEmail)} committerName={text(commit.committerName)}
        signatureHtml={signatureHtml} authorDate={text(authorDate)} committed={bothDates ? text(commitDate) : null}
        avatar={avatarsOn ? <GitGraphAvatar email={commit.authorEmail} url={gitGraphAvatarUrlFor(state, commit.authorEmail)} size={18} source={state} /> : null}
      />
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
    const url = issueUrlOf(issueLinking.url, m);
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
  const keys = uniqueKeys(rows.map(row => (row.kind === 'folder' ? `d:${row.key}` : `f:${row.change.path}`)));
  return (
    <div className="gg-file-tree">
      {rows.map((row, i) => (row.kind === 'folder'
        ? <GgFolderRow key={keys[i]} row={row} />
        : <GgFileRow key={keys[i]} file={row.change} opts={{ ...opts, name: row.name, depth: row.depth }} />))}
    </div>
  );
}

export function GgFolderRow({ row }: { row: GgTreeRow }): ReactElement {
  const ctx = useGgDraw();
  const fold = () => {
    if (!ctx) return;
    const { state } = ctx;
    if (state.collapsedFolders.has(row.key)) state.collapsedFolders.delete(row.key); else state.collapsedFolders.add(row.key);
    gitGraphRenderDetailsPanel(ctx.project, state, ctx.body);
  };
  return <GgFolderRowView row={row} onFold={fold} chevron={gitGraphIcon(row.collapsed ? 'chevronRight' : 'chevronDown', 11)} folderIcon={gitGraphIcon('folder', 12)} />;
}

/** Every file shows its A/M/D/R/U letter, as in the Changes view. */
export function GgFileRow({ file, opts = {} }: { file: GgFileChange; opts?: GgFileListOpts }): ReactElement {
  const ctx = useGgDraw();
  return (
    <GgFileRowView
      file={file} opts={opts} status={text(file.status)} glyph={gitGraphFileStatusGlyph(String(file.status))}
      onOpen={() => { if (ctx) gitGraphOpenFileDiff(ctx.project, ctx.state, ctx.body, { repo: gitGraphDetailsRepo(ctx.state), filePath: file.path }); }}
      onMenu={(e) => {
        e.preventDefault();
        if (ctx) gitGraphOpenContextMenu(ctx.project, ctx.state, ctx.body, e.currentTarget, { x: e.clientX, y: e.clientY });
      }}
    />
  );
}

// --- After the details are on screen ---

/**
 * What still has to happen once the details are drawn (docked by
 * gitGraphRenderDetailsPanel, inline by the tab): the open file's viewer goes
 * in its slot, as it was or built, since CodeMirror's host stays imperative.
 * The listeners are the components' own handlers (useGgDraw), not wired here.
 */
export function gitGraphDetailsDrawn(_project: GgProject, state: GgState, _body: GgBody, container: HTMLElement): void {
  if (!gitGraphOpenFileFor(state)) { dropKeptFileView(state); return; }
  gitGraphPlaceFileView(container, state);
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
export function gitGraphOpenFileDiff(project: GgProject, state: GgState, body: GgBody, target: { repo: GgRepo | null | undefined; filePath: string | null | undefined; forceWorkingTree?: boolean }): GgOpenFile | null {
  const { repo, filePath } = target;
  return gitGraphOpenFileIn(project, state, body, { repo, filePath, kind: target.forceWorkingTree ? 'working' : 'diff' });
}

/** "View File at this Revision" (file-menu item): the file as it is in the record's commit, in the same place. */
export function gitGraphViewFileAtRevision(project: GgProject, state: GgState, body: GgBody, { repo, file }: { repo: GgRepo; file: { path?: string } | null | undefined }): GgOpenFile | null {
  return gitGraphOpenFileIn(project, state, body, { repo, filePath: file && file.path, kind: 'revision' });
}
