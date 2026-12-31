// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An open pull request in the Pull Requests view,
// as GitHub's page of it: four tabs (Conversation, Commits, Checks, Files
// changed), the conversation with its sidebar (reviewers, assignees, labels),
// the editors of every message, reviews, the commits and their files, the
// checks with their logs and re-runs. tab.ts draws the list and its rows; this
// module draws what is under an open row (<PrDetail>) and the dialogs of
// Change base, Hide and Review changes.
//
// <PrDetail> is a live React tree: the components of conversation.tsx,
// commits-checks.tsx, files.tsx and pr-editor.tsx, given their handlers
// through PrdLive and the Commits, Checks and Files `live` props. The legacy
// view painted the whole detail again at every change (new nodes: typed text
// reset, <details> closed): here a repaint bumps the paint counter kept in the
// pull request's detail state (prdState) and the tree under <PrDetail> is
// keyed by it, so it is new at each paint and nothing else is.
//
// Page globals (PICONS, showContextMenu, gitDiffLines, openActionsRun) are read
// at call time. Every read and every change goes through window.api
// (pull-request-detail.js and pull-request-edits.js in the main process,
// through gh). Each tab reads its data when it is first shown and keeps it per
// pull request; a change reads again what it touched. GitHub's HTML passes
// through prSafeHtml (markdown.ts), and is set in one place per component
// (dangerouslySetInnerHTML), as the legacy view set it with innerHTML.
//
// While the focus is in a field of an open pull request (a comment being
// written, the title), the view does not paint that pull request again: the
// repaint waits until the focus leaves (prFlushPending), and the drafts of
// every editor live in the repository's state, so a repaint puts them back.
import { useLayoutEffect, useSyncExternalStore } from 'react';
import type { ReactElement } from 'react';
import { textOr } from '../../../common/unknown-values';
import { gitDiffLines } from '../git-workspace/workspace';
import { pageDeps } from './page-deps';
import { pageHas } from './page-has';
import { SaveAsTrialButton } from '../agent-profiles/save-as-trial';
import { Checks, Commits } from './commits-checks';
import type { Commit } from './commits-checks-helpers';
import { PrDepsProvider, PrdConversation, PrdLiveProvider, PrdTabs } from './conversation';
import type { PrDeps } from './conversation';
import { prdRerun, prdLoadCommitFiles, prdLoadLog, prdToggleViewed } from './detail-flows';
import { bridge, icons } from './detail-actions';
import { detailLive } from './detail-live';
import { inLayoutEffect, prdAfterPaint, prdLoad, prdRefresh, prdRepaint, storeOf } from './detail-data';
import { prdState, prdStopPoll, setIn, type DetailCtx, type DetailPr, type TabState } from './detail-model';
import { PrFiles } from './files';
import { GithubConflicts } from './github-conflicts';
import { prEscape, prLinkClick, prSafeHtml } from './markdown';
import { PullOverlap } from './overlap';
import { PaintStamp } from './paint-stamp';
import { prMarkInHtml } from './search-mark-html';
import { prApi } from './pr-api';
import { prAttr, prFileView, prFilesKey, prReadTextDiff, prRelative, prRemoteOpts, prRepoState, prSearchOf, type Project } from './tab-model';
import { prRepaint } from './tab-paint';

export { PR_CHECKS_POLL_MS, PR_DETAIL_TAB_KEY, prBaseChoices, prDetailTab, prFindPr, prTypingIn, prdCommentType, prdDuration, prdLabelStyle, prdShape, prdState, prdStopPoll, setPrDetailTab } from './detail-model';
export type { ChecksEntryD, CommitsEntryD, ConversationEntry, DetailCtx, DetailState } from './detail-model';
export { prFlushPending, prdAfterChange, prdAfterPaint, prdContext, prdEnsure, prdLoad, prdRefresh, prdRepaint } from './detail-data';
export { prdCloseEditor, prdEditorProps, prdFocusEditor, prdLoadMoreTimeline, prdMessageMenuItems, prdSimpleChange, prdToggleReaction } from './detail-actions';
export { prChangeBaseDialog, prdDeleteDialog, prdLoadCommitFiles, prdLoadLog, prdOpenSidePicker, prdRerun, prdReviewDialog, prdToggleViewed } from './detail-flows';

const repoData = (project: Project, state: TabState, repoPath: string): DetailCtx['data'] => prRepoState(project.id, state, repoPath);

/** What the components take from the page: the icons, GitHub's HTML made safe, the diff lines, the relative time. */
export function prdDeps(): PrDeps {
  return {
    icons: icons(),
    safeHtml: (html, fallback) => prSafeHtml(html, fallback),
    diffLinesHtml: pageHas.gitDiffLines ? (text, filename) => gitDiffLines(text, { filename }) : undefined,
    relative: (iso, now) => prRelative(iso, now),
  };
}

// --- Small pieces ---

/**
 * An avatar as markup, for the menus the page fills with HTML (the People
 * filter of tab.ts). The detail itself draws <PrdAvatar>.
 */
export function prdAvatarHtml(login: string | null | undefined, url: string | null | undefined, size = 20): string {
  const safe = typeof url === 'string' && /^https:\/\//i.test(url) ? url : null;
  if (safe) {
    const sized = `${safe}${safe.includes('?') ? '&' : '?'}s=${size * 2}`;
    return `<img class="pr-avatar" src="${prAttr(sized)}" width="${size}" height="${size}" alt="" loading="lazy" referrerpolicy="no-referrer">`;
  }
  return `<span class="pr-avatar pr-avatar--none" style="width:${size}px;height:${size}px" aria-hidden="true">${prEscape(textOr(login, '?').slice(0, 1).toUpperCase())}</span>`;
}

// --- The tree ---

export type PrDetailProps = { project: Project; state: TabState; repoPath: string; pr: DetailPr; /** What the row was painted as: a new one is a new paint of what is under it too. */ stamp?: string | number };

/**
 * What is under an open row: the four tabs and the tab shown. A new paint (the
 * counter in the pull request's detail state, or the row's) draws it again over
 * the same nodes; what keeps a state of its own starts over (<Fresh>).
 */
export function PrDetail({ project, state, repoPath, pr, stamp = 0 }: Readonly<PrDetailProps>): ReactElement {
  const data = repoData(project, state, repoPath);
  const d = prdState(data, pr);
  const store = storeOf(d);
  // A pull request given again (the list was read) replaces the one a refresh chose.
  if (store.seen !== pr) {
    store.seen = pr;
    store.pr = null;
  }
  const subscribe = (listener: () => void): (() => void) => {
    store.listeners.add(listener);
    return () => {
      store.listeners.delete(listener);
    };
  };
  const paint = useSyncExternalStore(
    subscribe,
    () => d.paint,
    () => d.paint,
  );
  return <PrDetailBody stamp={`${stamp}.${paint}`} project={project} state={state} repoPath={repoPath} pr={store.pr ?? pr} />;
}

function PrDetailBody({ project, state, repoPath, pr, stamp = 0 }: Readonly<PrDetailProps>): ReactElement {
  const data = repoData(project, state, repoPath);
  const d = prdState(data, pr);
  const ctx: DetailCtx = { project, state, repoPath, pr, data, d };

  // Once the tabs are drawn: read what this tab needs, watch the checks.
  useLayoutEffect(() => {
    inLayoutEffect(() => prdAfterPaint(ctx));
    return () => prdStopPoll(d);
    // Once per paint.
  }, [stamp]); // eslint-disable-line react-hooks/exhaustive-deps -- once per paint, which the stamp counts

  // The list's search: its words marked in the description and every comment, in their HTML before it goes in the page.
  const deps = prdDeps();
  const search = prSearchOf(state) as Parameters<typeof prMarkInHtml>[1];
  const shownDeps = d.tab === 'conversation' && d.conversation?.pr && search?.terms.length ? { ...deps, safeHtml: (html: string | null | undefined, fallback: string | null | undefined) => prMarkInHtml(deps.safeHtml(html, fallback), search) } : deps;

  const repaint = (): void => prdRepaint(ctx);
  const live = detailLive(ctx);

  return (
    <PaintStamp stamp={stamp}>
      <PrDepsProvider deps={shownDeps}>
        <PrdLiveProvider live={live}>
          <PrdTabs pr={pr} d={d} />
          <div className="pr-tab-body" role="tabpanel" onClick={d.tab === 'conversation' ? prLinkClick : undefined}>
            {tabContent(ctx, repaint)}
          </div>
        </PrdLiveProvider>
      </PrDepsProvider>
    </PaintStamp>
  );
}

/** What the open tab shows. */
function tabContent(ctx: DetailCtx, repaint: () => void): ReactElement {
  if (ctx.d.tab === 'files') return <FilesTab ctx={ctx} repaint={repaint} />;
  if (ctx.d.tab === 'commits') return <CommitsTab ctx={ctx} />;
  if (ctx.d.tab === 'checks') return <ChecksTab ctx={ctx} />;
  return <ConversationTab ctx={ctx} />;
}

/** The Conversation tab, with what is read apart from it: the overlapping pull requests, and the conflicts. */
function ConversationTab({ ctx }: Readonly<{ ctx: DetailCtx }>): ReactElement {
  const { project, repoPath, pr, data, d } = ctx;
  const overlap = <PullOverlap projectId={project.id} folder={repoPath} ask={{ forge: 'github', remote: data.remote, number: pr.number }} />;
  const conversation = <PrdConversation conv={d.conversation} pr={pr} d={d} drafts={data.drafts} overlap={overlap} conflicts={<GithubConflicts ctx={ctx} />} />;
  if (pr.state !== 'CLOSED') return conversation;
  // Closed without a merge: its work was turned down.
  const request = { projectId: project.id, folder: repoPath, head: textOr(pr.headOid, ''), base: textOr(pr.base, ''), title: textOr(pr.title, `#${pr.number}`) };
  return (
    <>
      <div className="ws-card-row">
        <SaveAsTrialButton request={request} />
      </div>
      {conversation}
    </>
  );
}

/** The Files changed tab: the pull request's files, read once per head commit, with their Viewed boxes. */
function FilesTab({ ctx, repaint }: Readonly<{ ctx: DetailCtx; repaint: () => void }>): ReactElement {
  const { project, state, repoPath, pr, data, d } = ctx;
  const key = prFilesKey(pr);
  const entry = data.files.get(key);
  if (!entry) return <PrFiles entry={{ loading: true }} />;
  const openPaths = setIn(data.openFiles, key);
  const closedFolders = setIn(data.closedFolders, key);
  const viewed = pr.id && d.viewed && !d.viewed.error && d.viewed.map ? d.viewed.map : null;
  return (
    <PrFiles
      entry={entry}
      open={openPaths}
      view={prFileView()}
      closedFolders={closedFolders}
      viewed={viewed}
      search={prSearchOf(state)}
      live={{
        repaint,
        retry: () => {
          data.files.delete(key);
          repaint();
        },
        onView: () => prRepaint(project, state, repoPath),
        onViewed: viewed
          ? (file, on) => {
              void prdToggleViewed(ctx, file, on, openPaths);
            }
          : undefined,
        loadDiff: (file) => prReadTextDiff(() => prApi('getPullRequestFileDiff', project.id, repoPath, prRemoteOpts(data, { number: pr.number, path: file.path, oldPath: file.oldPath || null, status: file.status }))),
      }}
    />
  );
}

/** The files of an open commit of the Commits tab, read when the commit is opened. */
function commitFilesView(ctx: DetailCtx, commit: Commit): ReactElement {
  const { project, state, repoPath, data, d } = ctx;
  const open = setIn(d.commitOpen, commit.oid);
  const folders = setIn(d.commitFolders, commit.oid);
  return (
    <PrFiles
      entry={d.commitFiles.get(commit.oid) || { loading: true }}
      open={open}
      view={prFileView()}
      closedFolders={folders}
      live={{
        repaint: () => prdRefresh(ctx),
        retry: () => {
          d.commitFiles.delete(commit.oid);
          void prdLoadCommitFiles(ctx, commit.oid);
        },
        onView: () => prRepaint(project, state, repoPath),
        loadDiff: (file) => prReadTextDiff(() => prApi('getPullRequestFileDiff', project.id, repoPath, prRemoteOpts(data, { sha: commit.oid, path: file.path, oldPath: file.oldPath || null, status: file.status }))),
      }}
    />
  );
}

function CommitsTab({ ctx }: Readonly<{ ctx: DetailCtx }>): ReactElement {
  const { d } = ctx;
  return (
    <Commits
      entry={d.commits}
      openCommits={d.openCommits}
      now={new Date()}
      icons={icons()}
      live={{
        retry: () => {
          void prdLoad(ctx, 'commits');
        },
        toggle: (commit) => {
          if (d.openCommits.has(commit.oid)) d.openCommits.delete(commit.oid);
          else {
            d.openCommits.add(commit.oid);
            if (!d.commitFiles.has(commit.oid)) void prdLoadCommitFiles(ctx, commit.oid);
          }
          prdRefresh(ctx);
        },
        copySha: (commit) => {
          void bridge()?.writeClipboard?.(commit.oid);
        },
        web: (commit) => {
          void bridge()?.openExternal?.(commit.url);
        },
        files: (commit) => commitFilesView(ctx, commit),
      }}
    />
  );
}

function ChecksTab({ ctx }: Readonly<{ ctx: DetailCtx }>): ReactElement {
  const { project, repoPath, d } = ctx;
  return (
    <Checks
      entry={d.checks}
      openLogs={d.openLogs}
      logs={d.logs}
      canOpenActions={pageHas.openActionsRun}
      icons={icons()}
      live={{
        retry: () => {
          void prdLoad(ctx, 'checks');
        },
        details: (url) => {
          void bridge()?.openExternal?.(url);
        },
        // A GitHub Actions job opens in the Actions view, on its run's page (project-actions-view.js).
        actions: (runId, jobId) => {
          pageDeps.openActionsRun(project, { repoPath, runId: Number(runId), jobId: Number(jobId) || null });
        },
        log: (jobId) => {
          const job = Number(jobId);
          if (d.openLogs.has(job)) d.openLogs.delete(job);
          else {
            d.openLogs.add(job);
            if (!d.logs.has(job) || d.logs.get(job)?.error) void prdLoadLog(ctx, job);
          }
          prdRefresh(ctx);
        },
        rerun: (params) => prdRerun(ctx, params),
        // A log opens at its end, where a failure says why.
        scrollLog: (jobId, pre) => {
          const job = Number(jobId);
          if (d.logsScrolled?.has(job)) return;
          pre.scrollTop = pre.scrollHeight;
          (d.logsScrolled || (d.logsScrolled = new Set())).add(job);
        },
      }}
    />
  );
}
