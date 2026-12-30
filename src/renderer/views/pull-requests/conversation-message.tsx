// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A message of the Conversation tab (the description, a comment, a review) and
// a thread of review comments on a file's lines.
import type { MouseEvent, ReactElement } from 'react';
import type { MaybeText } from './commits-checks-helpers';
import { ChangeButton, Icon, PrEditorMarkup, PrdAvatar, PrdWhen, str, usePrDeps, usePrdLive } from './conversation-base';
import type { PrMessage, PrThread, PrdMessageProps, PrdThreadProps } from './conversation-types';

const PR_REACTIONS: [string, string][] = [
  ['THUMBS_UP', '👍'],
  ['THUMBS_DOWN', '👎'],
  ['LAUGH', '😄'],
  ['HOORAY', '🎉'],
  ['CONFUSED', '😕'],
  ['HEART', '❤️'],
  ['ROCKET', '🚀'],
  ['EYES', '👀'],
];
const PR_ASSOCIATIONS: Record<string, string> = {
  OWNER: 'Owner',
  MEMBER: 'Member',
  COLLABORATOR: 'Collaborator',
  CONTRIBUTOR: 'Contributor',
  FIRST_TIME_CONTRIBUTOR: 'First-time contributor',
  FIRST_TIMER: 'First-time contributor',
};
type ReviewState = { word: string; icon: string; kind: string };
const COMMENTED: ReviewState = { word: 'reviewed', icon: 'messages', kind: 'muted' };
const PR_REVIEW_STATES: Partial<Record<string, ReviewState>> = {
  APPROVED: { word: 'approved these changes', icon: 'check', kind: 'ok' },
  CHANGES_REQUESTED: { word: 'requested changes', icon: 'x', kind: 'fail' },
  COMMENTED,
  DISMISSED: { word: 'reviewed (dismissed)', icon: 'messages', kind: 'muted' },
  PENDING: { word: 'started a review', icon: 'messages', kind: 'muted' },
};

const reviewState = (message: PrMessage): ReviewState => PR_REVIEW_STATES[message.state ?? ''] || COMMENTED;

function PrdAssociation({ message, prAuthor }: Readonly<{ message: PrMessage; prAuthor: string }>): ReactElement {
  const badges: string[] = [];
  if (message.author && message.author === prAuthor && message.kind !== 'description') badges.push('Author');
  const role = PR_ASSOCIATIONS[message.association ?? ''];
  if (role) badges.push(role);
  return (
    <>
      {badges.map((b) => (
        <span key={b} className="pr-assoc">
          {b}
        </span>
      ))}
    </>
  );
}

function PrdReactions({ message }: Readonly<{ message: PrMessage }>): ReactElement | null {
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
          >
            {emoji}
            <span>{r.count}</span>
          </button>
        );
      })}
    </div>
  );
}

/** The words of a message's header: "commented", "approved these changes"… */
export function prdVerb(message: PrMessage): string {
  if (message.kind === 'description') return 'opened this';
  if (message.kind === 'review') return reviewState(message).word;
  return 'commented';
}

export function prdEditorKey(message: PrMessage): string {
  return message.kind === 'description' ? 'edit:description' : `edit:${message.id}`;
}

/** The editor of a message: the description's, or a comment's. */
function MessageEditor({ message, draft }: Readonly<{ message: PrMessage; draft: string | null }>): ReactElement {
  const description = message.kind === 'description';
  return <PrEditorMarkup editorKey={prdEditorKey(message)} text={draft ?? message.body ?? ''} placeholder={description ? 'Describe the change' : 'Leave a comment'} buttons={[{ act: 'save', label: description ? 'Update description' : 'Update comment', primary: true }]} cancel message={message} />;
}

type MessageBodyProps = Readonly<{ message: PrMessage; editing: boolean; draft: string | null; hidden: boolean }>;

/** A message's text: its editor, the line that hides it, or GitHub's HTML of it. */
function MessageBody({ message, editing, draft, hidden }: MessageBodyProps): ReactElement | null {
  const deps = usePrDeps();
  const live = usePrdLive();
  if (editing) return <MessageEditor message={message} draft={draft} />;
  if (hidden) {
    return (
      <div className="pr-msg-hidden">
        This comment was hidden as {str(message.minimized).replace(/_/g, ' ')}.{' '}
        <button type="button" className="pr-link-btn" data-act="show-hidden" data-msg={str(message.id ?? '')} onClick={live?.showHidden ? () => live.showHidden?.(str(message.id ?? '')) : undefined}>
          Show it
        </button>
      </div>
    );
  }
  // nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- GitHub's HTML goes through DOMPurify (prSafeHtml); without it, only escaped text is shown
  if (message.body && message.body.trim()) return <div className="pr-msg-body pr-md" dangerouslySetInnerHTML={{ __html: deps.safeHtml(message.bodyHtml, message.body) }} />;
  return message.kind === 'description' ? <div className="pr-msg-body pr-muted">No description provided.</div> : null;
}

/** The buttons at the end of a message's header: add a reaction, and "…". */
function MessageTools({ message, msgId }: Readonly<{ message: PrMessage; msgId: string }>): ReactElement {
  const live = usePrdLive();
  return (
    <span className="pr-msg-tools">
      {message.can?.react && message.id ? (
        <button
          type="button"
          className="pr-msg-tool"
          data-act="react-add"
          data-subject={message.id}
          title="Add a reaction"
          aria-label="Add a reaction"
          onClick={
            live?.reactAdd
              ? (e: MouseEvent<HTMLElement>) => {
                  e.stopPropagation();
                  live.reactAdd?.(message, e.currentTarget);
                }
              : undefined
          }
        >
          ☺︎
        </button>
      ) : null}
      <button
        type="button"
        className="pr-msg-tool"
        data-act="msg-more"
        data-msg={msgId}
        title="More"
        aria-label="More for this message"
        onClick={
          live?.more
            ? (e: MouseEvent<HTMLElement>) => {
                e.stopPropagation();
                live.more?.(message, e.currentTarget);
              }
            : undefined
        }
      >
        <Icon name="dots" size={12} />
      </button>
    </span>
  );
}

/** What names a message in the page: the description has no id of its own. */
const messageId = (message: PrMessage): string => message.id || 'description';

const messageClass = (message: PrMessage, compact: boolean): string => `pr-msg${compact ? ' pr-msg--compact' : ''}${message.kind === 'review' ? ' pr-msg--review' : ''}`;

type MessageHeadProps = Readonly<{ message: PrMessage; prAuthor: string; now: Date; compact: boolean }>;

/** A message's header: who, what they did, when, and its tools. */
function MessageHead({ message, prAuthor, now, compact }: MessageHeadProps): ReactElement {
  const state = message.kind === 'review' ? reviewState(message) : null;
  return (
    <header className="pr-msg-head">
      <PrdAvatar login={message.author} url={message.avatar} size={compact ? 18 : 22} />
      {state ? (
        <span className={`pr-review-icon pr-review-icon--${state.kind}`}>
          <Icon name={state.icon} size={12} />
        </span>
      ) : null}
      <span className="pr-msg-author">{message.author || 'ghost'}</span>
      <span className="pr-msg-verb">{prdVerb(message)}</span>
      <PrdWhen iso={message.submittedAt || message.createdAt} now={now} />
      {message.editedAt ? (
        <span className="pr-edited" title={`Edited ${message.editedAt}`}>
          edited
        </span>
      ) : null}
      <PrdAssociation message={message} prAuthor={prAuthor} />
      <MessageTools message={message} msgId={messageId(message)} />
    </header>
  );
}

export function PrdMessage({ message, prAuthor = '', now = new Date(), editing = false, draft = null, shownHidden = false, compact = false }: Readonly<PrdMessageProps>): ReactElement {
  const hidden = !!message.minimized && !shownHidden;
  return (
    <article className={messageClass(message, compact)} data-msg={messageId(message)}>
      <MessageHead message={message} prAuthor={prAuthor} now={now} compact={compact} />
      <MessageBody message={message} editing={editing} draft={draft} hidden={hidden} />
      {editing || hidden ? null : <PrdReactions message={message} />}
    </article>
  );
}

// --- Threads ---

export function PrdHunk({ hunk, lines = 5, path = '' }: Readonly<{ hunk: MaybeText; lines?: number; path?: string }>): ReactElement | null {
  const deps = usePrDeps();
  const all = (hunk || '').split('\n');
  const head = all[0] && all[0].startsWith('@@') ? [all[0]] : [];
  const tail = all.slice(head.length).slice(-lines);
  if (!tail.length) return null;
  const text = [...head, ...tail].join('\n');
  // nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- gitDiffLines escapes every line of the hunk
  if (deps.diffLinesHtml) return <pre className="git-diff pr-thread-hunk" dangerouslySetInnerHTML={{ __html: deps.diffLinesHtml(text, path) }} />;
  return <pre className="git-diff pr-thread-hunk">{text}</pre>;
}

/** The head of a thread: its file and line, and whether it is outdated or resolved (a resolved one opens from here). */
function ThreadHead({ thread, open }: Readonly<{ thread: PrThread; open: boolean }>): ReactElement {
  const live = usePrdLive();
  return (
    <div className="pr-thread-head">
      <button type="button" className="pr-thread-toggle" data-act="thread-toggle" aria-expanded={open} disabled={thread.resolved ? undefined : true} onClick={thread.resolved && live?.threadToggle ? () => live.threadToggle?.(thread) : undefined}>
        {thread.resolved ? (
          <span className="pr-chevron">
            <Icon name="chevronRight" size={10} />
          </span>
        ) : null}
        <span className="pr-thread-path mono" title={thread.path}>
          {thread.path}
        </span>
        {thread.line != null ? <span className="pr-thread-line">line {thread.line}</span> : null}
      </button>
      {thread.outdated ? <span className="pr-flag">Outdated</span> : null}
      {thread.resolved ? <span className="pr-flag pr-flag--ok">Resolved{thread.resolvedBy ? ` by ${thread.resolvedBy}` : ''}</span> : null}
    </div>
  );
}

/** Resolve or Unresolve, when the viewer may. */
function ResolveButton({ thread }: Readonly<{ thread: PrThread }>): ReactElement | null {
  if (thread.resolved) {
    return thread.can.unresolve ? (
      <ChangeButton className="ws-ghost ws-ghost--sm" act="thread-unresolve" params={{ kind: 'thread-unresolve', threadId: thread.id }}>
        Unresolve conversation
      </ChangeButton>
    ) : null;
  }
  return thread.can.resolve ? (
    <ChangeButton className="ws-ghost ws-ghost--sm" act="thread-resolve" params={{ kind: 'thread-resolve', threadId: thread.id }}>
      Resolve conversation
    </ChangeButton>
  ) : null;
}

type ThreadActionsProps = Readonly<{ thread: PrThread; replyKey: string; replying: boolean; drafts: PrdThreadProps['drafts'] }>;

/** Under an open thread: Reply… (or the reply being written), then Resolve. */
function ThreadActions({ thread, replyKey, replying, drafts }: ThreadActionsProps): ReactElement {
  const live = usePrdLive();
  let reply: ReactElement | null = null;
  if (thread.can.reply) {
    reply = replying ? (
      <PrEditorMarkup editorKey={replyKey} text={drafts.get(replyKey) || ''} placeholder="Reply" buttons={[{ act: 'reply', label: 'Reply', primary: true }]} cancel />
    ) : (
      <button type="button" className="pr-reply-btn" data-act="thread-reply" onClick={live?.threadReply ? () => live.threadReply?.(thread) : undefined}>
        Reply…
      </button>
    );
  }
  return (
    <div className="pr-thread-actions">
      {reply}
      {replying ? null : <ResolveButton thread={thread} />}
    </div>
  );
}

type ThreadCommentsProps = Readonly<{ thread: PrThread; prAuthor: string; now: Date; d: PrdThreadProps['d']; drafts: PrdThreadProps['drafts'] }>;

/** The comments of an open thread, each editable in place. */
function ThreadComments({ thread, prAuthor, now, d, drafts }: ThreadCommentsProps): ReactElement {
  return (
    <>
      {thread.comments.map((c, i) => (
        <PrdMessage key={c.id ?? i} message={c} prAuthor={prAuthor} now={now} compact editing={d.editors.has(prdEditorKey(c))} draft={drafts.get(prdEditorKey(c)) ?? null} shownHidden={d.shownHidden.has(c.id ?? '')} />
      ))}
    </>
  );
}

export function PrdThread({ thread, prAuthor = '', now = new Date(), d, drafts }: Readonly<PrdThreadProps>): ReactElement {
  const open = !thread.resolved || d.openThreads.has(thread.id);
  const replyKey = `reply:${thread.id}`;
  return (
    <div className={`pr-thread${thread.resolved ? ' is-resolved' : ''}`} data-thread={thread.id}>
      <ThreadHead thread={thread} open={open} />
      {open ? <PrdHunk hunk={thread.diffHunk} lines={5} path={thread.path} /> : null}
      {open ? <ThreadComments thread={thread} prAuthor={prAuthor} now={now} d={d} drafts={drafts} /> : null}
      {open ? <ThreadActions thread={thread} replyKey={replyKey} replying={d.editors.has(replyKey)} drafts={drafts} /> : null}
    </div>
  );
}
