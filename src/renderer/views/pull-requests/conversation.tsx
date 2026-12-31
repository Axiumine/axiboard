// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Conversation tab of an open pull request, as React: the same markup as
// the builders of the former pull-request-detail-view.js (prdTabsHtml,
// prdMessageHtml, prdThreadHtml, prdEventHtml, prdStatusBoxHtml,
// prdComposerHtml, prdSidebarHtml, prdConversationHtml, prdTimelineHtml).
// conversation.golden.test.tsx proves each component against the legacy
// builder's output. Rendered with no PrdLive (the tests, renderToStaticMarkup)
// they are markup only; the view gives them its handlers through PrdLiveProvider.
//
// What the legacy functions took from globals comes in through PrDeps: the
// icons (PICONS), GitHub's HTML made safe (prSafeHtml), the diff lines of a
// hunk (gitDiffLines) and the relative time (prRelative).
import type { MouseEvent, ReactElement, ReactNode } from 'react';
import { Icon, PrEditorMarkup, PrdAvatar, PrdCheckDot, PrdLabel, PrdWhen, ChangeButton, str, usePrdLive } from './conversation-base';
import { PrdCommitsGroup, PrdEvent } from './conversation-events';
import { PrdMessage, PrdThread, prdEditorKey } from './conversation-message';
import type { PrCommit, PrConversation, PrDetailState, PrDrafts, PrHead, PrLabel, PrListItem, PrMessage, PrPerson, PrReviewer, PrThread, PrTimelineItem, PrdLive, PrdTab } from './conversation-types';
import { isCommit, isEvent } from './timeline-kinds';
import type { EditorButton } from './pr-editor';

export { PrDepsProvider, PrEditorMarkup, PrdAvatar, PrdLabel, PrdLiveProvider } from './conversation-base';
export { PrdHunk, PrdMessage, PrdThread, prdEditorKey } from './conversation-message';
export { PrdCommitsGroup, PrdEvent, PrdEventText } from './conversation-events';
export type { PrCommit, PrConversation, PrDeps, PrDetailState, PrDrafts, PrEvent, PrHead, PrLabel, PrListItem, PrMessage, PrThread, PrTimelineItem, PrdLive, PrdMessageProps, PrdTab } from './conversation-types';

// --- Constants of the legacy view ---

const PR_DETAIL_TABS: [string, string][] = [
  ['conversation', 'Conversation'],
  ['commits', 'Commits'],
  ['checks', 'Checks'],
  ['files', 'Files changed'],
];
export type PrEditorButton = EditorButton;

// --- Tabs ---

type Counts = Record<string, number | null | undefined>;

/** The commits the tab counts: the ones read, else what the conversation says of the pull request, else the list. */
function commitsCounted(pr: PrListItem, d: PrDetailState): number | null | undefined {
  if (d.commits?.list) return d.commits.totalCount;
  const head = d.conversation?.pr;
  return head ? head.commitCount : (pr.commitCount ?? null);
}

function counts(pr: PrListItem, d: PrDetailState): Counts {
  const head = d.conversation?.pr;
  return {
    conversation: head ? head.comments : (pr.comments ?? null),
    commits: commitsCounted(pr, d),
    checks: d.checks?.list ? d.checks.list.length : null,
    files: pr.changedFiles ?? null,
  };
}

export function PrdTabs({ pr, d }: Readonly<{ pr: PrListItem; d: PrDetailState }>): ReactElement {
  const live = usePrdLive();
  const n = counts(pr, d);
  return (
    <div className="pr-tabs" role="tablist" aria-label={`Pull request #${pr.number}`}>
      {PR_DETAIL_TABS.map(([key, label]) => {
        const on = d.tab === key;
        const count = n[key];
        return (
          <button key={key} type="button" className={`pr-tab${on ? ' on' : ''}`} role="tab" aria-selected={on} data-tab={key} onClick={live?.tab ? () => live.tab?.(key) : undefined}>
            {label}
            {count == null ? null : <span className="pr-tab-count">{count}</span>}
            {key === 'checks' ? <PrdCheckDot state={d.checks?.rollup || pr.checks} /> : null}
          </button>
        );
      })}
      <span className="pr-tabs-end">
        {pr.state === 'OPEN' ? (
          <button type="button" className="ws-btn ws-btn--sm" data-act="review" onClick={live?.review ? () => live.review?.() : undefined}>
            <Icon name="messages" size={12} />
            <span>Review changes</span>
          </button>
        ) : null}
      </span>
    </div>
  );
}

// --- Status box, composer, sidebar ---

const UPDATE_BRANCH_TABS: PrdTab[] = ['conversation', 'commits', 'checks'];

/** A line of the status box: the kind of its dot and what it says. */
type StatusRow = [kind: string, text: string];

/** What the checks came to; null when the pull request has none. */
function checksRow(checks: string | null | undefined): StatusRow | null {
  if (checks === 'SUCCESS') return ['ok', 'All checks have passed'];
  if (checks === 'FAILURE' || checks === 'ERROR') return ['fail', 'Some checks were not successful'];
  if (checks === 'PENDING' || checks === 'EXPECTED') return ['wait', "Some checks haven't completed yet"];
  return null;
}

/** What the reviews decided; null when none is asked for. */
function reviewRow(decision: string | null | undefined): StatusRow | null {
  if (decision === 'APPROVED') return ['ok', 'Changes approved'];
  if (decision === 'CHANGES_REQUESTED') return ['fail', 'Changes requested'];
  if (decision === 'REVIEW_REQUIRED') return ['wait', 'Review required'];
  return null;
}

/** The lines of the status box, without the one of a branch that is behind. */
function statusRows(pr: PrListItem, head: PrHead): StatusRow[] {
  const rows = [checksRow(head.checks ?? pr.checks), reviewRow(head.reviewDecision ?? pr.reviewDecision)].filter((row): row is StatusRow => row !== null);
  if ((head.mergeable ?? pr.mergeable) === 'CONFLICTING') rows.push(['fail', `This branch has conflicts with ${pr.base} that must be resolved`]);
  if (pr.isDraft) rows.push(['muted', 'This pull request is still a work in progress']);
  return rows;
}

/** The buttons that bring the base branch's changes into this one. */
function updateBranch(pr: PrListItem, head: PrHead): ReactElement {
  return (
    <div className="pr-status-update">
      <span>Merge the latest changes from {str(pr.base)} into this branch.</span>
      <ChangeButton className="ws-btn ws-btn--sm" act="update-branch" method="MERGE" params={{ kind: 'update-branch', pullRequestId: head.id, headOid: head.headOid, method: 'MERGE' }} tabs={UPDATE_BRANCH_TABS}>
        Update with merge commit
      </ChangeButton>
      <ChangeButton className="ws-btn ws-btn--sm" act="update-branch" method="REBASE" params={{ kind: 'update-branch', pullRequestId: head.id, headOid: head.headOid, method: 'REBASE' }} tabs={UPDATE_BRANCH_TABS}>
        Update with rebase
      </ChangeButton>
    </div>
  );
}

export function PrdStatusBox({ pr, conv }: Readonly<{ pr: PrListItem; conv?: PrConversation | null | undefined }>): ReactElement | null {
  if (pr.state !== 'OPEN') return null;
  const head: PrHead = conv?.pr || {};
  const rows = statusRows(pr, head);
  const behind = (head.mergeStateStatus ?? pr.mergeStateStatus) === 'BEHIND';
  if (behind) rows.push(['wait', 'This branch is out-of-date with the base branch']);
  if (!rows.length) return null;
  const canUpdate = head.can ? head.can.updateBranch : pr.viewerCanUpdateBranch;
  const update = behind && canUpdate ? updateBranch(pr, head) : null;
  return (
    <div className="pr-status">
      {rows.map(([kind, text]) => (
        <div key={text} className={`pr-status-row pr-status-row--${kind}`}>
          <span className={`pr-dot pr-dot--${kind}`} />
          <span>{text}</span>
        </div>
      ))}
      {update}
    </div>
  );
}

export function PrdComposer({ pr, conv, drafts }: Readonly<{ pr: PrListItem; conv?: PrConversation | null | undefined; drafts: PrDrafts }>): ReactElement {
  const key = `composer:${pr.number}`;
  const head: PrHead = conv?.pr || {};
  const buttons: PrEditorButton[] = [];
  if (pr.state === 'OPEN' && (head.can ? head.can.close : pr.viewerCanClose)) buttons.push({ act: 'close', label: 'Close with comment' });
  if (pr.state === 'CLOSED' && (head.can ? head.can.reopen : pr.viewerCanReopen)) buttons.push({ act: 'reopen', label: 'Reopen with comment' });
  buttons.push({ act: 'comment', label: 'Comment', primary: true });
  return (
    <div className="pr-composer">
      <PrEditorMarkup editorKey={key} text={drafts.get(key) || ''} placeholder="Leave a comment" buttons={buttons} />
    </div>
  );
}

export function PrdReviewerState({ state }: Readonly<{ state?: string | undefined }>): ReactElement {
  const table: Record<string, [string, string]> = {
    APPROVED: ['ok', 'Approved'],
    CHANGES_REQUESTED: ['fail', 'Requested changes'],
    COMMENTED: ['muted', 'Commented'],
    DISMISSED: ['muted', 'Dismissed'],
    REQUESTED: ['wait', 'Awaiting review'],
    PENDING: ['wait', 'Awaiting review'],
  };
  const s = table[state ?? ''] || ['muted', ''];
  return <span className={`pr-dot pr-dot--${s[0]}`} title={s[1]} aria-label={s[1]} />;
}

function SideSection({ sideKey, title, editable, items, empty }: Readonly<{ sideKey: string; title: string; editable: boolean; items: ReactNode; empty: string }>): ReactElement {
  const live = usePrdLive();
  return (
    <section className="pr-side" data-side={sideKey}>
      <header className="pr-side-head">
        <span>{title}</span>
        {editable ? (
          <button
            type="button"
            className="pr-side-edit"
            data-act="side-edit"
            data-side={sideKey}
            title={`Edit ${title.toLowerCase()}`}
            aria-label={`Edit ${title.toLowerCase()}`}
            onClick={
              live?.sideEdit
                ? (e: MouseEvent<HTMLElement>) => {
                    e.stopPropagation();
                    live.sideEdit?.(sideKey, e.currentTarget);
                  }
                : undefined
            }
          >
            <Icon name="gear" size={12} />
          </button>
        ) : null}
      </header>
      <div className="pr-side-body">{items || <span className="pr-muted">{empty}</span>}</div>
    </section>
  );
}

/** The people and teams asked to review, each with the state of the review; null for none. */
function reviewerItems(reviewers: PrReviewer[]): ReactElement[] | null {
  return reviewers.length
    ? reviewers.map((r, i) => (
        <div key={i} className="pr-side-person">
          {r.kind === 'team' ? (
            <span className="pr-avatar pr-avatar--none" style={{ width: '18px', height: '18px' }}>
              <Icon name="messages" size={10} />
            </span>
          ) : (
            <PrdAvatar login={r.login} url={r.avatar} size={18} />
          )}
          <span>{r.kind === 'team' ? r.name : r.login}</span>
          <PrdReviewerState state={r.state} />
        </div>
      ))
    : null;
}

function assigneeItems(assignees: PrPerson[]): ReactElement[] | null {
  return assignees.length
    ? assignees.map((a, i) => (
        <div key={i} className="pr-side-person">
          <PrdAvatar login={a.login} url={a.avatar} size={18} />
          <span>{a.login}</span>
        </div>
      ))
    : null;
}

function labelItems(labels: PrLabel[]): ReactElement | null {
  return labels.length ? (
    <div className="pr-side-labels">
      {labels.map((l, i) => (
        <PrdLabel key={i} label={l} />
      ))}
    </div>
  ) : null;
}

export function PrdSidebar({ head }: Readonly<{ head: PrHead }>): ReactElement {
  const reviewers = head.reviewers || [];
  const assignees = head.assignees || [];
  const labels = head.labels || [];
  return (
    <aside className="pr-sidebar" aria-label="Reviewers, assignees and labels">
      <SideSection sideKey="reviewers" title="Reviewers" editable={!!head.can?.update && head.state === 'OPEN'} empty="No reviews" items={reviewerItems(reviewers)} />
      <SideSection sideKey="assignees" title="Assignees" editable={!!head.can?.assign} empty="No one assigned" items={assigneeItems(assignees)} />
      <SideSection sideKey="labels" title="Labels" editable={!!head.can?.label} empty="None yet" items={labelItems(labels)} />
    </aside>
  );
}

// --- The whole tab ---

export type PrdConversationProps = {
  pr: PrListItem;
  now?: Date;
  d: Pick<PrDetailState, 'openThreads' | 'shownHidden' | 'editors'>;
  drafts: PrDrafts;
};

/** The threads of each review, in the order they came. */
function threadsOfReviews(threads: PrThread[]): Map<string | null | undefined, PrThread[]> {
  const byReview = new Map<string | null | undefined, PrThread[]>();
  for (const thread of threads) {
    const list = byReview.get(thread.reviewId) || [];
    list.push(thread);
    byReview.set(thread.reviewId, list);
  }
  return byReview;
}

/** The line of a review that is nothing but its threads' comments. */
function ReviewLine({ message, now }: Readonly<{ message: PrMessage; now: Date }>): ReactElement {
  return (
    <div className="pr-event pr-event--review">
      <span className="pr-event-icon">
        <Icon name="messages" size={12} />
      </span>
      <span className="pr-event-text">
        <b>{str(message.author)}</b> reviewed
      </span>
      <PrdWhen iso={message.submittedAt} now={now} />
    </div>
  );
}

/** What every part of the timeline is drawn with. */
type TimelineContext = Readonly<{ prAuthor: string | undefined; now: Date; d: PrdConversationProps['d']; drafts: PrDrafts }>;

/** A thread of the timeline, the `at`th part of it. */
function threadPart(thread: PrThread, at: number, { prAuthor, now, d, drafts }: TimelineContext): ReactElement {
  return <PrdThread key={`t${thread.id}-${at}`} thread={thread} prAuthor={prAuthor} now={now} d={d} drafts={drafts} />;
}

/** A message or a review; a review that is nothing but its threads' comments is a line, so that only they show. */
function messagePart(item: PrTimelineItem, at: number, hasThreads: boolean, { prAuthor, now, d, drafts }: TimelineContext): ReactElement {
  const message: PrMessage = item;
  if (item.kind === 'review' && !(message.body ?? '').trim() && hasThreads && message.state === 'COMMENTED') {
    return <ReviewLine key={`r${at}`} message={message} now={now} />;
  }
  return <PrdMessage key={`m${at}`} message={message} prAuthor={prAuthor} now={now} editing={d.editors.has(prdEditorKey(message))} draft={drafts.get(prdEditorKey(message))} shownHidden={d.shownHidden.has(message.id ?? '')} />;
}

/** The threads drawn under an item: a review's own. */
function threadsUnder(item: PrTimelineItem, byReview: Map<string | null | undefined, PrThread[]>): PrThread[] {
  return item.kind === 'review' ? byReview.get(item.id) || [] : [];
}

/** The threads no review has placed: at the end, once the whole timeline is there. */
function unplacedThreads(conv: PrConversation, shown: ReadonlySet<string>): PrThread[] {
  return conv.hasNextPage ? [] : (conv.threads || []).filter((thread) => !shown.has(thread.id));
}

/** The timeline's parts in order: consecutive commits as one group, a review's threads under it. */
function timelineParts(conv: PrConversation, context: TimelineContext): ReactElement[] {
  const parts: ReactElement[] = [];
  const threadsByReview = threadsOfReviews(conv.threads || []);
  const shown = new Set<string>();
  let commits: PrCommit[] = [];
  const flush = (): void => {
    if (commits.length) parts.push(<PrdCommitsGroup key={`c${parts.length}`} commits={commits} now={context.now} />);
    commits = [];
  };
  for (const item of conv.items || []) {
    if (isCommit(item)) {
      commits.push(item);
      continue;
    }
    flush();
    if (isEvent(item)) {
      parts.push(<PrdEvent key={`e${parts.length}`} event={item} now={context.now} />);
      continue;
    }
    const threads = threadsUnder(item, threadsByReview);
    parts.push(messagePart(item, parts.length, threads.length > 0, context));
    for (const thread of threads) {
      shown.add(thread.id);
      parts.push(threadPart(thread, parts.length, context));
    }
  }
  flush();
  for (const thread of unplacedThreads(conv, shown)) parts.push(threadPart(thread, parts.length, context));
  return parts;
}

export function PrdTimeline({ conv, pr, now = new Date(), d, drafts }: Readonly<{ conv: PrConversation; pr: { author?: string } } & Omit<PrdConversationProps, 'pr'>>): ReactElement {
  return <>{timelineParts(conv, { prAuthor: pr.author, now, d, drafts })}</>;
}

/** `node` on an open pull request, nothing on the others. */
function whileOpen(pr: PrListItem, node: ReactNode): ReactNode {
  return pr.state === 'OPEN' ? node : null;
}

/** `conflicts`, on an open pull request GitHub cannot merge because of them. */
function conflictsOf(head: PrHead, pr: PrListItem, conflicts: ReactNode): ReactNode {
  return pr.state === 'OPEN' && (head.mergeable ?? pr.mergeable) === 'CONFLICTING' ? conflicts : null;
}

/** What stands for a conversation that could not be read. */
function unread(error: string, live: PrdLive | null): ReactElement {
  return (
    <div className="pr-files-empty is-error">
      <span>{error}</span>
      <button type="button" className="ws-btn ws-btn--sm" data-act="tab-retry" onClick={live?.retry ? () => live.retry?.() : undefined}>
        Retry
      </button>
    </div>
  );
}

/** Load more, under a timeline that has another page. */
function moreOfTimeline(conv: PrConversation, live: PrdLive | null): ReactElement {
  return (
    <div className="pr-more">
      <button type="button" className="ws-btn ws-btn--sm" data-act="timeline-more" disabled={conv.loadingMore ? true : undefined} onClick={live?.timelineMore ? () => live.timelineMore?.() : undefined}>
        {conv.loadingMore ? 'Loading…' : 'Load more'}
      </button>
    </div>
  );
}

export function PrdConversation({ conv, pr, now = new Date(), d, drafts, overlap, conflicts }: Readonly<PrdConversationProps & { conv: PrConversation | null | undefined; overlap?: ReactNode; /** Drawn under the status box of an open pull request that has conflicts. */ conflicts?: ReactNode }>): ReactElement {
  const live = usePrdLive();
  if (!conv || (conv.loading && !conv.pr))
    return (
      <div className="pr-files-empty">
        <span className="git-loading-dot" />
        Reading the conversation…
      </div>
    );
  if (conv.error && !conv.pr) return unread(conv.error, live);
  const head: PrHead = conv.pr ?? {};
  const prWithState: PrListItem = { ...pr, state: head.state || pr.state };
  return (
    <div className="pr-conv">
      <div className="pr-conv-main">
        <PrdMessage message={{ ...head, kind: 'description', id: head.id }} prAuthor={head.author} now={now} editing={d.editors.has('edit:description')} draft={drafts.get('edit:description')} />
        <div className="pr-timeline">
          <PrdTimeline conv={conv} pr={head} now={now} d={d} drafts={drafts} />
        </div>
        {conv.hasNextPage ? moreOfTimeline(conv, live) : null}
        {whileOpen(prWithState, overlap)}
        <PrdStatusBox pr={prWithState} conv={conv} />
        {conflictsOf(head, prWithState, conflicts)}
        <PrdComposer pr={prWithState} conv={conv} drafts={drafts} />
      </div>
      <PrdSidebar head={head} />
    </div>
  );
}
