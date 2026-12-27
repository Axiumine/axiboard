// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A merge request's timeline, oldest first, as GitLab's page shows it: the comments, the threads (with their replies,
// resolved or not, on a line of the diff or not) and what happened between them (approvals, commits, labels, assignees, a new title,
// closing and reopening, mentions elsewhere).
import type { ReactElement } from 'react';
import { PICONS } from '../../../ui/icons';
import { Icon } from '../../issues/parts';
import { When } from '../../pull-requests/commits-checks';
import { PrEditor } from '../../pull-requests/pr-editor';
import { SafeHtml } from '../../pull-requests/pr-markdown';
import { markdownHtml, previewer, webOf } from './markdown';
import { reply, setResolved } from './mr-actions';
import type { MrCtx } from './mr-actions';
import type { TimelineItem } from './model';
import { NoteCard, cardOfNote } from './NoteCard';

const EVENT_ICONS = new Map<string, keyof typeof PICONS>([
  ['approved', 'check'],
  ['unapproved', 'x'],
  ['merged', 'merge'],
  ['auto-merge', 'merge'],
  ['closed', 'x'],
  ['reopened', 'refresh'],
  ['draft', 'pencil'],
  ['commit', 'branch'],
  ['assignee', 'file'],
  ['reviewer', 'file'],
  ['label', 'tag'],
  ['milestone', 'list'],
  ['title', 'pencil'],
  ['description', 'pencil'],
  ['branch', 'branch'],
  ['resolved', 'check'],
  ['mention', 'link'],
]);

/** The first line of a system note, without the marks of Markdown, and the lines after it. */
export function splitEvent(body: string): { first: string; rest: string } {
  const [first = '', ...more] = body.trim().split('\n');
  return { first: first.replaceAll('**', '').replaceAll('`', ''), rest: more.join('\n').trim() };
}

type EventItem = Extract<TimelineItem, { kind: 'event' }>;

function Event({ ctx, event }: Readonly<{ ctx: MrCtx; event: EventItem }>): ReactElement {
  const icon = EVENT_ICONS.get(event.type);
  const { first, rest } = splitEvent(event.body);
  return (
    <div className={`pr-event pr-event--${event.type}`}>
      <span className="pr-event-icon">{icon ? <Icon name={icon} size={12} /> : null}</span>
      <span className="pr-event-text">
        <b>{event.actor.username}</b>
        {` ${first}`}
      </span>
      <When iso={event.createdAt} />
      {rest ? (
        <div className="pr-event-body pr-md">
          <SafeHtml html={markdownHtml(rest, webOf(ctx.ctl.target))} fallbackText={rest} />
        </div>
      ) : null}
    </div>
  );
}

type ThreadItem = Extract<TimelineItem, { kind: 'thread' }>;

function Reply({ ctx, thread }: Readonly<{ ctx: MrCtx; thread: ThreadItem }>): ReactElement {
  const key = `reply:${thread.id}`;
  const { drafts } = ctx.detail;
  return (
    <PrEditor
      editorKey={key}
      drafts={drafts}
      placeholder="Reply"
      cancel
      focus
      buttons={[{ act: 'reply', label: 'Reply', primary: true }]}
      preview={previewer(webOf(ctx.ctl.target))}
      onCancel={() => {
        ctx.detail.editing = null;
        ctx.ctl.bump();
      }}
      onAction={async (_act, text, ui) => {
        const answer = await reply(ctx, thread.id, text);
        if (!answer.ok) {
          ui.setError(answer.error || 'GitLab did not take the reply.');
          return;
        }
        drafts.set(key, '');
      }}
    />
  );
}

function ThreadHead({ thread }: Readonly<{ thread: ThreadItem }>): ReactElement {
  const place = thread.position;
  const line = place ? (place.newLine ?? place.oldLine) : null;
  return (
    <div className="pr-thread-head">
      {place ? (
        <span className="pr-thread-path mono" title={place.path}>
          {line ? `${place.path}:${line}` : place.path}
        </span>
      ) : (
        <span className="pr-muted">Thread</span>
      )}
      {thread.resolved ? <span className="pr-flag pr-flag--ok">{'Resolved' + (thread.resolvedBy ? ' by ' + thread.resolvedBy.username : '')}</span> : null}
    </div>
  );
}

function ThreadActions({ ctx, thread }: Readonly<{ ctx: MrCtx; thread: ThreadItem }>): ReactElement {
  const { detail, ctl } = ctx;
  const replying = detail.editing === `reply:${thread.id}`;
  return (
    <div className="pr-thread-actions">
      {replying ? (
        <Reply ctx={ctx} thread={thread} />
      ) : (
        <button
          type="button"
          className="ws-btn ws-btn--sm"
          data-act="reply"
          onClick={() => {
            detail.editing = `reply:${thread.id}`;
            ctl.bump();
          }}
        >
          Reply
        </button>
      )}
      {thread.resolvable && !replying ? (
        <button
          type="button"
          className="ws-ghost ws-ghost--sm"
          data-act="resolve"
          onClick={() => {
            void setResolved(ctx, thread.id, !thread.resolved);
          }}
        >
          {thread.resolved ? 'Unresolve thread' : 'Resolve thread'}
        </button>
      ) : null}
    </div>
  );
}

function Thread({ ctx, thread }: Readonly<{ ctx: MrCtx; thread: ThreadItem }>): ReactElement {
  const { detail, ctl } = ctx;
  const open = !thread.resolved || detail.shown.has(thread.id);
  const toggle = (): void => {
    if (!detail.shown.delete(thread.id)) detail.shown.add(thread.id);
    ctl.bump();
  };
  return (
    <div className={`pr-thread${thread.resolved ? ' is-resolved' : ''}`} data-thread={thread.id}>
      <ThreadHead thread={thread} />
      {thread.resolved ? (
        <button type="button" className="pr-thread-toggle" aria-expanded={open} onClick={toggle}>
          {open ? 'Hide the thread' : 'Show the thread'}
        </button>
      ) : null}
      {open ? thread.notes.map((note) => <NoteCard key={note.id} ctx={ctx} card={cardOfNote(note)} compact />) : null}
      {open ? <ThreadActions ctx={ctx} thread={thread} /> : null}
    </div>
  );
}

export function Timeline({ ctx }: Readonly<{ ctx: MrCtx }>): ReactElement {
  return (
    <div className="pr-timeline">
      {ctx.detail.items.map((item) => {
        if (item.kind === 'event') return <Event key={item.id} ctx={ctx} event={item} />;
        if (item.kind === 'thread') return <Thread key={item.id} ctx={ctx} thread={item} />;
        return <NoteCard key={item.id} ctx={ctx} card={cardOfNote(item.note)} />;
      })}
    </div>
  );
}
