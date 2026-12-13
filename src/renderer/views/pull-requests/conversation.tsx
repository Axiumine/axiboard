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
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { CSSProperties, MouseEvent, ReactElement, ReactNode } from 'react';
import { Icon as SvgIcon } from '../../ui/Icon';
import { Fresh } from './paint-stamp';
import { PrEditor } from './pr-editor';
import type { EditorButton, PrEditorProps } from './pr-editor';
import { usePainter } from '../../theme/react';

// --- What the view is given ---

export type IconFn = (size?: number) => string;

export type PrDeps = {
  /** PICONS: SVG strings by name. */
  icons: Record<string, IconFn | undefined>;
  /** prSafeHtml: GitHub's HTML through DOMPurify (or the plain fallback). */
  safeHtml: (html: string | null | undefined, fallbackText: string | null | undefined) => string;
  /** gitDiffLines: the HTML of a hunk's lines; without it the hunk shows as text. */
  diffLinesHtml?: (text: string, filename: string) => string;
  /** prRelative: "3 days ago"; '' when the date is not one. */
  relative: (iso: string | null | undefined, now: Date) => string;
};

const defaultRelative = (iso: string | null | undefined, now: Date): string => {
  void now;
  const date = new Date(iso ?? '');
  if (!iso || Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
};

const DEFAULT_DEPS: PrDeps = {
  icons: {},
  safeHtml: (_html, fallback) => `<p class="pr-md-plain">${String(fallback || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`,
  relative: defaultRelative,
};

const PrDepsContext = createContext<PrDeps>(DEFAULT_DEPS);

export function PrDepsProvider({ deps, children }: { deps: PrDeps; children: ReactNode }): ReactElement {
  return <PrDepsContext.Provider value={deps}>{children}</PrDepsContext.Provider>;
}

const usePrDeps = (): PrDeps => useContext(PrDepsContext);

// --- What the view does on a click, when it is live ---

/** The handlers of the live view; none of them when the components are only rendered to markup. */
export type PrdLive = {
  /** A tab was clicked. */
  tab?(key: string): void;
  /** Review changes. */
  review?(): void;
  /** Retry, in the Conversation tab's error line. */
  retry?(): void;
  /** The "…" of a message. */
  more?(message: PrMessage, anchor: HTMLElement): void;
  /** "Show it", on a hidden comment. */
  showHidden?(id: string): void;
  /** The ☺︎ of a message. */
  reactAdd?(message: PrMessage, anchor: HTMLElement): void;
  /** A reaction chip. */
  react?(message: PrMessage, content: string): void;
  /** A resolved thread's head. */
  threadToggle?(thread: PrThread): void;
  /** Reply… */
  threadReply?(thread: PrThread): void;
  /** Resolve, Unresolve, Update with…: true once GitHub did it. */
  change?(params: Record<string, unknown>, opts?: { tabs?: string[] }): Promise<boolean>;
  /** Load more. */
  timelineMore?(): void;
  /** The gear of a sidebar section. */
  sideEdit?(side: string, anchor: HTMLElement): void;
  /** What the editor of `key` (of `message`, for an edit) is given besides its markup: drafts, preview, actions. */
  editor?(opts: { key: string; message?: PrMessage }): Partial<PrEditorProps>;
};

const PrdLiveContext = createContext<PrdLive | null>(null);

export function PrdLiveProvider({ live, children }: { live: PrdLive; children: ReactNode }): ReactElement {
  return <PrdLiveContext.Provider value={live}>{children}</PrdLiveContext.Provider>;
}

export const usePrdLive = (): PrdLive | null => useContext(PrdLiveContext);

/** A button whose change is asked of GitHub: it waits (disabled, is-busy) until the answer, and is back when GitHub refused. */
function ChangeButton(props: { className: string; act: string; method?: string; params: Record<string, unknown>; tabs?: string[]; children: ReactNode }): ReactElement {
  // A paint of the detail gives the button back as it was before the change.
  return <Fresh><ChangeButtonBody {...props} /></Fresh>;
}

function ChangeButtonBody({ className, act, method, params, tabs, children }: {
  className: string; act: string; method?: string; params: Record<string, unknown>; tabs?: string[]; children: ReactNode;
}): ReactElement {
  const live = usePrdLive();
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const run = live?.change ? (async (): Promise<void> => {
    setBusy(true);
    const ok = await live.change?.(params, tabs ? { tabs } : undefined);
    if (!ok && mounted.current) setBusy(false);
  }) : undefined;
  return (
    <button type="button" className={busy ? `${className} is-busy` : className} data-act={act} data-method={method} disabled={busy ? true : undefined} onClick={run}>{children}</button>
  );
}

export type PrLabel = { id?: string; name: string; color?: string | null; description?: string | null };

export type PrReaction = { content: string; count: number; mine?: boolean };

export type PrMessage = {
  kind?: string;
  id?: string | null;
  url?: string;
  author?: string | null;
  avatar?: string | null;
  association?: string | null;
  body?: string | null;
  bodyHtml?: string | null;
  state?: string | null;
  createdAt?: string | null;
  submittedAt?: string | null;
  editedAt?: string | null;
  minimized?: string | null;
  can?: { update?: boolean; delete?: boolean; minimize?: boolean; react?: boolean };
  reactions?: PrReaction[] | null;
};

export type PrThread = {
  id: string;
  path: string;
  line?: number | null;
  resolved?: boolean;
  outdated?: boolean;
  resolvedBy?: string | null;
  reviewId?: string | null;
  diffHunk?: string | null;
  can: { resolve?: boolean; unresolve?: boolean; reply?: boolean };
  comments: PrMessage[];
};

export type PrEvent = {
  type: string;
  actor?: string | null;
  from?: string | null;
  to?: string | null;
  commit?: string | null;
  subject?: string | null;
  message?: string | null;
  label?: PrLabel | null;
  createdAt?: string | null;
};

export type PrCommit = { kind?: string; author: string; headline: string; short: string; createdAt?: string | null; checks?: string | null };

export type PrListItem = {
  number: number;
  state?: string;
  isDraft?: boolean;
  author?: string;
  base?: string;
  comments?: number | null;
  commitCount?: number | null;
  changedFiles?: number | null;
  checks?: string | null;
  reviewDecision?: string | null;
  mergeable?: string | null;
  mergeStateStatus?: string | null;
  viewerCanUpdateBranch?: boolean;
  viewerCanClose?: boolean;
  viewerCanReopen?: boolean;
};

export type PrReviewer = { kind?: string; login: string; name?: string; avatar?: string | null; state?: string };
export type PrPerson = { login: string; avatar?: string | null };

export type PrHead = {
  id?: string;
  headOid?: string;
  author?: string;
  state?: string;
  comments?: number;
  commitCount?: number;
  checks?: string | null;
  reviewDecision?: string | null;
  mergeable?: string | null;
  mergeStateStatus?: string | null;
  can?: { update?: boolean; assign?: boolean; label?: boolean; updateBranch?: boolean; close?: boolean; reopen?: boolean };
  reviewers?: PrReviewer[];
  assignees?: PrPerson[];
  labels?: PrLabel[];
} & PrMessage;

/** A message, a review, an event or a commit: told apart by `kind`. */
export type PrTimelineItem = PrMessage & Partial<Omit<PrEvent, 'createdAt'>> & { headline?: string; short?: string; checks?: string | null };

export type PrConversation = {
  loading?: boolean;
  loadingMore?: boolean;
  error?: string;
  pr?: PrHead;
  items?: PrTimelineItem[];
  threads?: PrThread[];
  hasNextPage?: boolean;
};

/** The parts of a pull request's view state (prdState) the builders read. */
export type PrDetailState = {
  tab?: string;
  conversation?: { pr?: { comments?: number; commitCount?: number } } | null;
  commits?: { list?: unknown; totalCount?: number } | null;
  checks?: { list?: unknown[]; rollup?: string | null } | null;
  openThreads: Set<string>;
  shownHidden: Set<string>;
  editors: Set<string>;
};

export type PrDrafts = Map<string, string>;

// --- Constants of the legacy view ---

const PR_DETAIL_TABS: [string, string][] = [['conversation', 'Conversation'], ['commits', 'Commits'], ['checks', 'Checks'], ['files', 'Files changed']];
const PR_REACTIONS: [string, string][] = [
  ['THUMBS_UP', '👍'], ['THUMBS_DOWN', '👎'], ['LAUGH', '😄'], ['HOORAY', '🎉'],
  ['CONFUSED', '😕'], ['HEART', '❤️'], ['ROCKET', '🚀'], ['EYES', '👀'],
];
const PR_ASSOCIATIONS: Record<string, string> = {
  OWNER: 'Owner', MEMBER: 'Member', COLLABORATOR: 'Collaborator', CONTRIBUTOR: 'Contributor',
  FIRST_TIME_CONTRIBUTOR: 'First-time contributor', FIRST_TIMER: 'First-time contributor',
};
type ReviewState = { word: string; icon: string; kind: string };
const PR_REVIEW_STATES: Record<string, ReviewState> = {
  APPROVED: { word: 'approved these changes', icon: 'check', kind: 'ok' },
  CHANGES_REQUESTED: { word: 'requested changes', icon: 'x', kind: 'fail' },
  COMMENTED: { word: 'reviewed', icon: 'messages', kind: 'muted' },
  DISMISSED: { word: 'reviewed (dismissed)', icon: 'messages', kind: 'muted' },
  PENDING: { word: 'started a review', icon: 'messages', kind: 'muted' },
};
const PR_EVENT_ICONS: Record<string, string> = {
  'force-pushed': 'push', 'base-changed': 'branch', renamed: 'pencil', closed: 'x', reopened: 'refresh', merged: 'merge',
  ready: 'check', draft: 'pencil', 'review-requested': 'messages', 'review-request-removed': 'messages', 'review-dismissed': 'x',
  labeled: 'tag', unlabeled: 'tag', assigned: 'file', unassigned: 'file', 'branch-deleted': 'trash', 'branch-restored': 'branch',
};

const str = (value: unknown): string => String(value);
const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

// --- Icons: PICONS strings as elements, where the legacy markup has them bare ---

function Icon({ name, size }: { name: string; size: number }): ReactElement | null {
  const fn = usePrDeps().icons[name];
  return fn ? <SvgIcon svg={fn(size)} /> : null;
}

// --- Small pieces ---

export function PrdAvatar({ login, url, size = 20 }: { login?: string | null; url?: string | null; size?: number }): ReactElement {
  const safe = typeof url === 'string' && /^https:\/\//i.test(url) ? url : null;
  if (safe) {
    const sized = `${safe}${safe.includes('?') ? '&' : '?'}s=${size * 2}`;
    return <img className="pr-avatar" src={sized} width={size} height={size} alt="" loading="lazy" referrerPolicy="no-referrer" />;
  }
  return <span className="pr-avatar pr-avatar--none" style={{ width: `${size}px`, height: `${size}px` }} aria-hidden="true">{String(login || '?').slice(0, 1).toUpperCase()}</span>;
}

function PrdWhen({ iso, now }: { iso?: string | null; now: Date }): ReactElement | null {
  const text = usePrDeps().relative(iso, now);
  return text ? <span className="pr-when" title={iso || ''}>{text}</span> : null;
}

/** A label's colours on the dark page: its own hue, lightened when it is dark. */
function labelStyle(color: string | null | undefined): CSSProperties {
  const hex = /^[0-9a-f]{6}$/i.test(color || '') ? (color as string) : '8a8aa0';
  const [r, g, b] = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
  const light = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const mix = light < 0.55 ? 0.5 : 0.1;
  const text = [r, g, b].map(v => Math.round(v + (255 - v) * mix));
  return {
    '--label-bg': `rgba(${r},${g},${b},0.18)`,
    '--label-border': `rgba(${r},${g},${b},0.45)`,
    '--label-text': `rgb(${text.join(',')})`,
  } as CSSProperties;
}

export function PrdLabel({ label }: { label: PrLabel }): ReactElement {
  const painter = usePainter();
  return <span className="pr-label" style={painter.style(labelStyle(label.color))} title={label.description || label.name}>{label.name}</span>;
}

function PrdCheckDot({ state }: { state: string | null | undefined }): ReactElement | null {
  const kind = state === 'SUCCESS' ? 'ok' : (state === 'FAILURE' || state === 'ERROR') ? 'fail' : (state === 'PENDING' || state === 'EXPECTED') ? 'wait' : null;
  if (!kind) return null;
  const title = { ok: 'Checks passed', fail: 'Checks failed', wait: 'Checks running' }[kind];
  return <span className={`pr-dot pr-dot--${kind}`} title={title} aria-label={title} />;
}

// --- The editor (prEditorHtml's markup) ---

export type PrEditorButton = EditorButton;

/** The editor (pr-editor.tsx): markup when rendered alone, the live editor with what the view gives it (drafts, preview, actions). */
export function PrEditorMarkup({ message, ...props }: Pick<PrEditorProps, 'editorKey' | 'text' | 'placeholder' | 'buttons' | 'cancel' | 'hint'> & { message?: PrMessage }): ReactElement {
  const live = usePrdLive();
  return <Fresh><PrEditor {...props} {...(live?.editor ? live.editor({ key: props.editorKey, message }) : null)} /></Fresh>;
}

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

// --- Messages ---

function PrdAssociation({ message, prAuthor }: { message: PrMessage; prAuthor: string }): ReactElement {
  const badges: string[] = [];
  if (message.author && message.author === prAuthor && message.kind !== 'description') badges.push('Author');
  const role = PR_ASSOCIATIONS[message.association ?? ''];
  if (role) badges.push(role);
  return <>{badges.map(b => <span key={b} className="pr-assoc">{b}</span>)}</>;
}

function PrdReactions({ message }: { message: PrMessage }): ReactElement | null {
  const live = usePrdLive();
  const chips = message.reactions || [];
  if (!chips.length) return null;
  return (
    <div className="pr-reactions">
      {chips.map((r) => {
        const emoji = (PR_REACTIONS.find(([c]) => c === r.content) || [])[1] || r.content;
        return (
          <button
            key={r.content}
            type="button"
            className={`pr-reaction${r.mine ? ' mine' : ''}`}
            data-react={r.content}
            data-subject={str(message.id ?? '')}
            aria-pressed={!!r.mine}
            disabled={message.can?.react ? undefined : true}
            title={r.mine ? 'Take your reaction back' : 'React too'}
            onClick={live?.react ? () => live.react?.(message, r.content) : undefined}
          >{emoji}<span>{r.count}</span></button>
        );
      })}
    </div>
  );
}

/** The words of a message's header: "commented", "approved these changes"… */
export function prdVerb(message: PrMessage): string {
  if (message.kind === 'description') return 'opened this';
  if (message.kind === 'review') return (PR_REVIEW_STATES[message.state ?? ''] || PR_REVIEW_STATES.COMMENTED).word;
  return 'commented';
}

export function prdEditorKey(message: PrMessage): string {
  return message.kind === 'description' ? 'edit:description' : `edit:${message.id}`;
}

export type PrdMessageProps = {
  message: PrMessage;
  prAuthor?: string;
  now?: Date;
  editing?: boolean;
  draft?: string | null;
  shownHidden?: boolean;
  compact?: boolean;
};

export function PrdMessage({ message, prAuthor = '', now = new Date(), editing = false, draft = null, shownHidden = false, compact = false }: PrdMessageProps): ReactElement {
  const deps = usePrDeps();
  const live = usePrdLive();
  const hidden = !!message.minimized && !shownHidden;
  const state = message.kind === 'review' ? (PR_REVIEW_STATES[message.state ?? ''] || PR_REVIEW_STATES.COMMENTED) : null;
  const msgId = message.id || 'description';
  let body: ReactNode;
  if (editing) {
    body = (
      <PrEditorMarkup
        editorKey={prdEditorKey(message)}
        text={draft ?? message.body ?? ''}
        placeholder={message.kind === 'description' ? 'Describe the change' : 'Leave a comment'}
        buttons={[{ act: 'save', label: message.kind === 'description' ? 'Update description' : 'Update comment', primary: true }]}
        cancel
        message={message}
      />
    );
  } else if (hidden) {
    body = (
      <div className="pr-msg-hidden">
        This comment was hidden as {str(message.minimized).replace(/_/g, ' ')}. <button type="button" className="pr-link-btn" data-act="show-hidden" data-msg={str(message.id ?? '')} onClick={live?.showHidden ? () => live.showHidden?.(str(message.id ?? '')) : undefined}>Show it</button>
      </div>
    );
  } else if (message.body && message.body.trim()) {
    body = <div className="pr-msg-body pr-md" dangerouslySetInnerHTML={{ __html: deps.safeHtml(message.bodyHtml, message.body) }} />;
  } else {
    body = message.kind === 'description' ? <div className="pr-msg-body pr-muted">No description provided.</div> : null;
  }
  return (
    <article className={`pr-msg${compact ? ' pr-msg--compact' : ''}${message.kind === 'review' ? ' pr-msg--review' : ''}`} data-msg={msgId}>
      <header className="pr-msg-head">
        <PrdAvatar login={message.author} url={message.avatar} size={compact ? 18 : 22} />
        {state ? <span className={`pr-review-icon pr-review-icon--${state.kind}`}><Icon name={state.icon} size={12} /></span> : null}
        <span className="pr-msg-author">{message.author || 'ghost'}</span>
        <span className="pr-msg-verb">{prdVerb(message)}</span>
        <PrdWhen iso={message.submittedAt || message.createdAt} now={now} />
        {message.editedAt ? <span className="pr-edited" title={`Edited ${message.editedAt}`}>edited</span> : null}
        <PrdAssociation message={message} prAuthor={prAuthor} />
        <span className="pr-msg-tools">
          {message.can?.react && message.id
            ? <button type="button" className="pr-msg-tool" data-act="react-add" data-subject={message.id} title="Add a reaction" aria-label="Add a reaction" onClick={live?.reactAdd ? (e: MouseEvent<HTMLElement>) => { e.stopPropagation(); live.reactAdd?.(message, e.currentTarget); } : undefined}>☺︎</button>
            : null}
          <button type="button" className="pr-msg-tool" data-act="msg-more" data-msg={msgId} title="More" aria-label="More for this message" onClick={live?.more ? (e: MouseEvent<HTMLElement>) => { e.stopPropagation(); live.more?.(message, e.currentTarget); } : undefined}><Icon name="dots" size={12} /></button>
        </span>
      </header>
      {body}
      {editing || hidden ? null : <PrdReactions message={message} />}
    </article>
  );
}

// --- Threads ---

export function PrdHunk({ hunk, lines = 5, path = '' }: { hunk?: string | null; lines?: number; path?: string }): ReactElement | null {
  const deps = usePrDeps();
  const all = String(hunk || '').split('\n');
  const head = all[0] && all[0].startsWith('@@') ? [all[0]] : [];
  const tail = all.slice(head.length).slice(-lines);
  if (!tail.length) return null;
  const text = [...head, ...tail].join('\n');
  if (deps.diffLinesHtml) return <pre className="git-diff pr-thread-hunk" dangerouslySetInnerHTML={{ __html: deps.diffLinesHtml(text, path) }} />;
  return <pre className="git-diff pr-thread-hunk">{text}</pre>;
}

export type PrdThreadProps = {
  thread: PrThread;
  prAuthor?: string;
  now?: Date;
  d: Pick<PrDetailState, 'openThreads' | 'shownHidden' | 'editors'>;
  drafts: PrDrafts;
};

export function PrdThread({ thread, prAuthor = '', now = new Date(), d, drafts }: PrdThreadProps): ReactElement {
  const live = usePrdLive();
  const open = !thread.resolved || d.openThreads.has(thread.id);
  const replyKey = `reply:${thread.id}`;
  const replying = d.editors.has(replyKey);
  const resolveBtn = thread.resolved
    ? (thread.can.unresolve ? <ChangeButton className="ws-ghost ws-ghost--sm" act="thread-unresolve" params={{ kind: 'thread-unresolve', threadId: thread.id }}>Unresolve conversation</ChangeButton> : null)
    : (thread.can.resolve ? <ChangeButton className="ws-ghost ws-ghost--sm" act="thread-resolve" params={{ kind: 'thread-resolve', threadId: thread.id }}>Resolve conversation</ChangeButton> : null);
  const reply = !open || !thread.can.reply ? null : (replying
    ? <PrEditorMarkup editorKey={replyKey} text={drafts.get(replyKey) || ''} placeholder="Reply" buttons={[{ act: 'reply', label: 'Reply', primary: true }]} cancel />
    : <button type="button" className="pr-reply-btn" data-act="thread-reply" onClick={live?.threadReply ? () => live.threadReply?.(thread) : undefined}>Reply…</button>);
  return (
    <div className={`pr-thread${thread.resolved ? ' is-resolved' : ''}`} data-thread={thread.id}>
      <div className="pr-thread-head">
        <button type="button" className="pr-thread-toggle" data-act="thread-toggle" aria-expanded={open} disabled={thread.resolved ? undefined : true} onClick={thread.resolved && live?.threadToggle ? () => live.threadToggle?.(thread) : undefined}>
          {thread.resolved ? <span className="pr-chevron"><Icon name="chevronRight" size={10} /></span> : null}
          <span className="pr-thread-path mono" title={thread.path}>{thread.path}</span>
          {thread.line != null ? <span className="pr-thread-line">line {thread.line}</span> : null}
        </button>
        {thread.outdated ? <span className="pr-flag">Outdated</span> : null}
        {thread.resolved ? <span className="pr-flag pr-flag--ok">Resolved{thread.resolvedBy ? ` by ${thread.resolvedBy}` : ''}</span> : null}
      </div>
      {open ? <PrdHunk hunk={thread.diffHunk} lines={5} path={thread.path} /> : null}
      {open ? thread.comments.map((c, i) => (
        <PrdMessage
          key={c.id ?? i}
          message={c}
          prAuthor={prAuthor}
          now={now}
          compact
          editing={d.editors.has(prdEditorKey(c))}
          draft={drafts.get(prdEditorKey(c))}
          shownHidden={d.shownHidden.has(c.id ?? '')}
        />
      )) : null}
      {open ? <div className="pr-thread-actions">{reply}{replying ? null : resolveBtn}</div> : null}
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

const UPDATE_BRANCH_TABS = ['conversation', 'commits', 'checks'];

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

export function PrdTimeline({ conv, pr, now = new Date(), d, drafts }: { conv: PrConversation; pr: { author?: string } } & Omit<PrdConversationProps, 'pr'>): ReactElement {
  const parts: ReactElement[] = [];
  const threadsByReview = new Map<string | null | undefined, PrThread[]>();
  for (const thread of conv.threads || []) {
    const list = threadsByReview.get(thread.reviewId) || [];
    list.push(thread);
    threadsByReview.set(thread.reviewId, list);
  }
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
    if (item.kind === 'commit') { commits.push(item as unknown as PrCommit); continue; }
    flush();
    if (item.kind === 'event') { parts.push(<PrdEvent key={`e${parts.length}`} event={item as unknown as PrEvent} now={now} />); continue; }
    const message = item as PrMessage;
    const threads = item.kind === 'review' ? (threadsByReview.get(message.id) || []) : [];
    // A review that is nothing but its threads' comments shows them only.
    if (item.kind === 'review' && !(message.body ?? '').trim() && threads.length && message.state === 'COMMENTED') {
      parts.push(
        <div key={`r${parts.length}`} className="pr-event pr-event--review">
          <span className="pr-event-icon"><Icon name="messages" size={12} /></span>
          <span className="pr-event-text"><b>{str(message.author)}</b> reviewed</span>
          <PrdWhen iso={message.submittedAt} now={now} />
        </div>,
      );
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

export function PrdConversation({ conv, pr, now = new Date(), d, drafts }: PrdConversationProps & { conv: PrConversation | null | undefined }): ReactElement {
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
        <PrdStatusBox pr={prWithState} conv={conv} />
        <PrdComposer pr={prWithState} conv={conv} drafts={drafts} />
      </div>
      <PrdSidebar head={head} />
    </div>
  );
}
