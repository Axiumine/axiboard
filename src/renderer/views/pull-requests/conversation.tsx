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
import { Icon, PrEditorMarkup, PrdAvatar, PrdCheckDot, PrdLabel, PrdWhen, ChangeButton, str, usePrDeps, usePrdLive } from './conversation-base';
import { PrdMessage, PrdThread, prdEditorKey } from './conversation-message';
import type {
  PrCommit, PrConversation, PrDetailState, PrDrafts, PrEvent, PrHead, PrListItem, PrMessage, PrThread, PrdTab,
} from './conversation-types';
import { isCommit, isEvent } from './timeline-kinds';
import type { EditorButton } from './pr-editor';

export { PrDepsProvider, PrEditorMarkup, PrdAvatar, PrdLabel, PrdLiveProvider } from './conversation-base';
export { PrdHunk, PrdMessage, PrdThread, prdEditorKey } from './conversation-message';
export type {
  PrCommit, PrConversation, PrDeps, PrDetailState, PrDrafts, PrEvent, PrHead, PrLabel, PrListItem, PrMessage, PrThread,
  PrTimelineItem, PrdLive, PrdMessageProps, PrdTab,
} from './conversation-types';

// --- Constants of the legacy view ---

const PR_DETAIL_TABS: [string, string][] = [['conversation', 'Conversation'], ['commits', 'Commits'], ['checks', 'Checks'], ['files', 'Files changed']];
const PR_EVENT_ICONS: Record<string, string> = {
  'force-pushed': 'push', 'base-changed': 'branch', renamed: 'pencil', closed: 'x', reopened: 'refresh', merged: 'merge',
  ready: 'check', draft: 'pencil', 'review-requested': 'messages', 'review-request-removed': 'messages', 'review-dismissed': 'x',
  labeled: 'tag', unlabeled: 'tag', assigned: 'file', unassigned: 'file', 'branch-deleted': 'trash', 'branch-restored': 'branch',
};

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

export type PrEditorButton = EditorButton;

// --- Tabs ---

type Counts = Record<string, number | null | undefined>;

function counts(pr: PrListItem, d: PrDetailState): Counts {
  const head = d.conversation?.pr;
  return {
    conversation: head ? head.comments : (pr.comments ?? null),
    commits: d.commits?.list ? d.commits.totalCount : (head ? head.commitCount : (pr.commitCount ?? null)),
    checks: d.checks?.list ? d.checks.list.length : null,
    files: pr.changedFiles ?? null,
  };
}

export function PrdTabs({ pr, d }: { pr: PrListItem; d: PrDetailState }): ReactElement {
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
        {pr.state === 'OPEN'
          ? <button type="button" className="ws-btn ws-btn--sm" data-act="review" onClick={live?.review ? () => live.review?.() : undefined}><Icon name="messages" size={12} /><span>Review changes</span></button>
          : null}
      </span>
    </div>
  );
}

// --- Events ---

/** One event of the timeline as a sentence. */
export function PrdEventText({ event }: { event: PrEvent }): ReactElement {
  const who = <b>{event.actor || 'ghost'}</b>;
  const code = (text: string | null | undefined): ReactElement => <span className="mono pr-event-ref">{text || ''}</span>;
  const subject = <b>{event.subject || 'someone'}</b>;
  switch (event.type) {
    case 'force-pushed': return <>{who} force-pushed the branch from {code(event.from)} to {code(event.to)}</>;
    case 'base-changed': return <>{who} changed the base branch from {code(event.from)} to {code(event.to)}</>;
    case 'renamed': return <>{who} changed the title <del>{str(event.from)}</del> {str(event.to)}</>;
    case 'closed': return <>{who} closed this</>;
    case 'reopened': return <>{who} reopened this</>;
    case 'merged': return <>{who} merged commit {code(event.commit)} into {code(event.to)}</>;
    case 'ready': return <>{who} marked this pull request as ready for review</>;
    case 'draft': return <>{who} marked this pull request as draft</>;
    case 'review-requested': return <>{who} requested a review from {subject}</>;
    case 'review-request-removed': return <>{who} removed the review request for {subject}</>;
    case 'review-dismissed': return <>{who} dismissed {subject}&apos;s review{event.message ? `: ${event.message}` : ''}</>;
    case 'labeled': return <>{who} added the <PrdLabel label={event.label || { name: '' }} /> label</>;
    case 'unlabeled': return <>{who} removed the <PrdLabel label={event.label || { name: '' }} /> label</>;
    case 'assigned': return event.subject === event.actor ? <>{who} self-assigned this</> : <>{who} assigned {subject}</>;
    case 'unassigned': return <>{who} unassigned {subject}</>;
    case 'branch-deleted': return <>{who} deleted the {code(event.to)} branch</>;
    case 'branch-restored': return <>{who} restored the head branch</>;
    default: return who;
  }
}

export function PrdEvent({ event, now = new Date() }: { event: PrEvent; now?: Date }): ReactElement {
  const iconName = PR_EVENT_ICONS[event.type];
  return (
    <div className={`pr-event pr-event--${event.type}`}>
      <span className="pr-event-icon">{iconName ? <Icon name={iconName} size={12} /> : null}</span>
      <span className="pr-event-text"><PrdEventText event={event} /></span>
      <PrdWhen iso={event.createdAt} now={now} />
    </div>
  );
}

export function PrdCommitsGroup({ commits, now = new Date() }: { commits: PrCommit[]; now?: Date }): ReactElement {
  const author = commits[0].author;
  const same = commits.every(c => c.author === author);
  const iconFn = usePrDeps().icons.push;
  return (
    <div className="pr-event pr-event--commits">
      <span className="pr-event-icon">{iconFn ? <Icon name="push" size={12} /> : null}</span>
      <div className="pr-event-body">
        <span className="pr-event-text">{same ? <b>{author}</b> : 'Commits were'} added {plural(commits.length, 'commit')}</span>
        <PrdWhen iso={commits[commits.length - 1].createdAt} now={now} />
        {commits.map((c, i) => (
          <div key={i} className="pr-event-commit">
            <PrdCheckDot state={c.checks} />
            <span className="pr-event-commit-title" title={c.headline}>{c.headline}</span>
            <span className="mono pr-event-ref">{c.short}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// --- Status box, composer, sidebar ---

const UPDATE_BRANCH_TABS: PrdTab[] = ['conversation', 'commits', 'checks'];

export function PrdStatusBox({ pr, conv }: { pr: PrListItem; conv?: PrConversation | null }): ReactElement | null {
  if (pr.state !== 'OPEN') return null;
  const head: PrHead = conv?.pr || {};
  const rows: [string, string][] = [];
  const checks = head.checks ?? pr.checks;
  if (checks === 'SUCCESS') rows.push(['ok', 'All checks have passed']);
  else if (checks === 'FAILURE' || checks === 'ERROR') rows.push(['fail', 'Some checks were not successful']);
  else if (checks === 'PENDING' || checks === 'EXPECTED') rows.push(['wait', 'Some checks haven\'t completed yet']);
  const decision = head.reviewDecision ?? pr.reviewDecision;
  if (decision === 'APPROVED') rows.push(['ok', 'Changes approved']);
  else if (decision === 'CHANGES_REQUESTED') rows.push(['fail', 'Changes requested']);
  else if (decision === 'REVIEW_REQUIRED') rows.push(['wait', 'Review required']);
  if ((head.mergeable ?? pr.mergeable) === 'CONFLICTING') rows.push(['fail', `This branch has conflicts with ${pr.base} that must be resolved`]);
  if (pr.isDraft) rows.push(['muted', 'This pull request is still a work in progress']);
  const behind = (head.mergeStateStatus ?? pr.mergeStateStatus) === 'BEHIND';
  const canUpdate = head.can ? head.can.updateBranch : pr.viewerCanUpdateBranch;
  let update: ReactElement | null = null;
  if (behind) {
    rows.push(['wait', 'This branch is out-of-date with the base branch']);
    if (canUpdate) {
      update = (
        <div className="pr-status-update">
          <span>Merge the latest changes from {str(pr.base)} into this branch.</span>
          <ChangeButton className="ws-btn ws-btn--sm" act="update-branch" method="MERGE" params={{ kind: 'update-branch', pullRequestId: head.id, headOid: head.headOid, method: 'MERGE' }} tabs={UPDATE_BRANCH_TABS}>Update with merge commit</ChangeButton>
          <ChangeButton className="ws-btn ws-btn--sm" act="update-branch" method="REBASE" params={{ kind: 'update-branch', pullRequestId: head.id, headOid: head.headOid, method: 'REBASE' }} tabs={UPDATE_BRANCH_TABS}>Update with rebase</ChangeButton>
        </div>
      );
    }
  }
  if (!rows.length) return null;
  return (
    <div className="pr-status">
      {rows.map(([kind, text]) => (
        <div key={text} className={`pr-status-row pr-status-row--${kind}`}><span className={`pr-dot pr-dot--${kind}`} /><span>{text}</span></div>
      ))}
      {update}
    </div>
  );
}

export function PrdComposer({ pr, conv, drafts }: { pr: PrListItem; conv?: PrConversation | null; drafts: PrDrafts }): ReactElement {
  const key = `composer:${pr.number}`;
  const head: PrHead = conv?.pr || {};
  const buttons: PrEditorButton[] = [];
  if (pr.state === 'OPEN' && (head.can ? head.can.close : pr.viewerCanClose)) buttons.push({ act: 'close', label: 'Close with comment' });
  if (pr.state === 'CLOSED' && (head.can ? head.can.reopen : pr.viewerCanReopen)) buttons.push({ act: 'reopen', label: 'Reopen with comment' });
  buttons.push({ act: 'comment', label: 'Comment', primary: true });
  return <div className="pr-composer"><PrEditorMarkup editorKey={key} text={drafts.get(key) || ''} placeholder="Leave a comment" buttons={buttons} /></div>;
}

export function PrdReviewerState({ state }: { state?: string }): ReactElement {
  const table: Record<string, [string, string]> = {
    APPROVED: ['ok', 'Approved'], CHANGES_REQUESTED: ['fail', 'Requested changes'], COMMENTED: ['muted', 'Commented'],
    DISMISSED: ['muted', 'Dismissed'], REQUESTED: ['wait', 'Awaiting review'], PENDING: ['wait', 'Awaiting review'],
  };
  const s = table[state ?? ''] || ['muted', ''];
  return <span className={`pr-dot pr-dot--${s[0]}`} title={s[1]} aria-label={s[1]} />;
}

function SideSection({ sideKey, title, editable, items, empty }: { sideKey: string; title: string; editable: boolean; items: ReactNode; empty: string }): ReactElement {
  const live = usePrdLive();
  return (
    <section className="pr-side" data-side={sideKey}>
      <header className="pr-side-head">
        <span>{title}</span>
        {editable
          ? <button type="button" className="pr-side-edit" data-act="side-edit" data-side={sideKey} title={`Edit ${title.toLowerCase()}`} aria-label={`Edit ${title.toLowerCase()}`} onClick={live?.sideEdit ? (e: MouseEvent<HTMLElement>) => { e.stopPropagation(); live.sideEdit?.(sideKey, e.currentTarget); } : undefined}><Icon name="gear" size={12} /></button>
          : null}
      </header>
      <div className="pr-side-body">{items || <span className="pr-muted">{empty}</span>}</div>
    </section>
  );
}

export function PrdSidebar({ head }: { head: PrHead }): ReactElement {
  const reviewers = head.reviewers || [];
  const assignees = head.assignees || [];
  const labels = head.labels || [];
  return (
    <aside className="pr-sidebar" aria-label="Reviewers, assignees and labels">
      <SideSection
        sideKey="reviewers" title="Reviewers" editable={!!head.can?.update && head.state === 'OPEN'} empty="No reviews"
        items={reviewers.length ? reviewers.map((r, i) => (
          <div key={i} className="pr-side-person">
            {r.kind === 'team'
              ? <span className="pr-avatar pr-avatar--none" style={{ width: '18px', height: '18px' }}><Icon name="messages" size={10} /></span>
              : <PrdAvatar login={r.login} url={r.avatar} size={18} />}
            <span>{r.kind === 'team' ? r.name : r.login}</span>
            <PrdReviewerState state={r.state} />
          </div>
        )) : null}
      />
      <SideSection
        sideKey="assignees" title="Assignees" editable={!!head.can?.assign} empty="No one assigned"
        items={assignees.length ? assignees.map((a, i) => (
          <div key={i} className="pr-side-person"><PrdAvatar login={a.login} url={a.avatar} size={18} /><span>{a.login}</span></div>
        )) : null}
      />
      <SideSection
        sideKey="labels" title="Labels" editable={!!head.can?.label} empty="None yet"
        items={labels.length ? <div className="pr-side-labels">{labels.map((l, i) => <PrdLabel key={i} label={l} />)}</div> : null}
      />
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
      <span className="pr-event-icon"><Icon name="messages" size={12} /></span>
      <span className="pr-event-text"><b>{str(message.author)}</b> reviewed</span>
      <PrdWhen iso={message.submittedAt} now={now} />
    </div>
  );
}

export function PrdTimeline({ conv, pr, now = new Date(), d, drafts }: { conv: PrConversation; pr: { author?: string } } & Omit<PrdConversationProps, 'pr'>): ReactElement {
  const parts: ReactElement[] = [];
  const threadsByReview = threadsOfReviews(conv.threads || []);
  const shown = new Set<string>();
  let commits: PrCommit[] = [];
  const flush = (): void => {
    if (commits.length) parts.push(<PrdCommitsGroup key={`c${parts.length}`} commits={commits} now={now} />);
    commits = [];
  };
  const threadEl = (thread: PrThread): ReactElement => (
    <PrdThread key={`t${thread.id}-${parts.length}`} thread={thread} prAuthor={pr.author} now={now} d={d} drafts={drafts} />
  );
  for (const item of conv.items || []) {
    if (isCommit(item)) { commits.push(item); continue; }
    flush();
    if (isEvent(item)) { parts.push(<PrdEvent key={`e${parts.length}`} event={item} now={now} />); continue; }
    const message = item as PrMessage;
    const threads = item.kind === 'review' ? (threadsByReview.get(message.id) || []) : [];
    // A review that is nothing but its threads' comments shows them only.
    if (item.kind === 'review' && !(message.body ?? '').trim() && threads.length && message.state === 'COMMENTED') {
      parts.push(<ReviewLine key={`r${parts.length}`} message={message} now={now} />);
    } else {
      parts.push(
        <PrdMessage
          key={`m${parts.length}`}
          message={message}
          prAuthor={pr.author}
          now={now}
          editing={d.editors.has(prdEditorKey(message))}
          draft={drafts.get(prdEditorKey(message))}
          shownHidden={d.shownHidden.has(message.id ?? '')}
        />,
      );
    }
    for (const thread of threads) { shown.add(thread.id); parts.push(threadEl(thread)); }
  }
  flush();
  if (!conv.hasNextPage) {
    for (const thread of conv.threads || []) {
      if (!shown.has(thread.id)) parts.push(threadEl(thread));
    }
  }
  return <>{parts}</>;
}

export function PrdConversation({ conv, pr, now = new Date(), d, drafts, overlap }: PrdConversationProps & { conv: PrConversation | null | undefined; overlap?: ReactNode }): ReactElement {
  const live = usePrdLive();
  if (!conv || (conv.loading && !conv.pr)) return <div className="pr-files-empty"><span className="git-loading-dot" />Reading the conversation…</div>;
  if (conv.error && !conv.pr) return <div className="pr-files-empty is-error"><span>{conv.error}</span><button type="button" className="ws-btn ws-btn--sm" data-act="tab-retry" onClick={live?.retry ? () => live.retry?.() : undefined}>Retry</button></div>;
  const head: PrHead = conv.pr ?? {};
  const prWithState: PrListItem = { ...pr, state: head.state || pr.state };
  return (
    <div className="pr-conv">
      <div className="pr-conv-main">
        <PrdMessage
          message={{ ...head, kind: 'description', id: head.id }}
          prAuthor={head.author}
          now={now}
          editing={d.editors.has('edit:description')}
          draft={drafts.get('edit:description')}
        />
        <div className="pr-timeline"><PrdTimeline conv={conv} pr={head} now={now} d={d} drafts={drafts} /></div>
        {conv.hasNextPage
          ? <div className="pr-more"><button type="button" className="ws-btn ws-btn--sm" data-act="timeline-more" disabled={conv.loadingMore ? true : undefined} onClick={live?.timelineMore ? () => live.timelineMore?.() : undefined}>{conv.loadingMore ? 'Loading…' : 'Load more'}</button></div>
          : null}
        {prWithState.state === 'OPEN' ? overlap : null}<PrdStatusBox pr={prWithState} conv={conv} />
        <PrdComposer pr={prWithState} conv={conv} drafts={drafts} />
      </div>
      <PrdSidebar head={head} />
    </div>
  );
}
