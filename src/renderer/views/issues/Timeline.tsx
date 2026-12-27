// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An issue's timeline, oldest first, as GitHub's page shows it: the comments, and what happened between them
// (labels, assignees, milestone, a new title, closing and reopening, locks, pins, mentions elsewhere).
import type { ReactElement } from 'react';
import { PICONS } from '../../ui/icons';
import { IssueComment } from './IssueComment';
import type { IssueCtx } from './issue-actions';
import type { TimelineEvent } from './model';
import { Label } from './parts';
import { EventRow, TimelineList } from './timeline-parts';

const EVENT_ICONS = new Map<string, keyof typeof PICONS>([
  ['closed', 'check'],
  ['reopened', 'refresh'],
  ['renamed', 'pencil'],
  ['labeled', 'tag'],
  ['unlabeled', 'tag'],
  ['assigned', 'file'],
  ['unassigned', 'file'],
  ['milestoned', 'list'],
  ['demilestoned', 'list'],
  ['locked', 'gear'],
  ['unlocked', 'gear'],
  ['pinned', 'note'],
  ['unpinned', 'note'],
  ['referenced', 'link'],
]);

const CLOSED_AS: Record<string, string> = { completed: 'closed this as completed', 'not-planned': 'closed this as not planned', duplicate: 'closed this as a duplicate' };

function Reference({ event }: Readonly<{ event: TimelineEvent }>): ReactElement {
  const open = (): void => {
    if (event.message) void window.api.openExternal(event.message);
  };
  return (
    <>
      mentioned this in {event.from}{' '}
      <button type="button" className="pr-link-btn" onClick={open}>
        {event.subject}
      </button>
      {event.to ? ` ${event.to}` : ''}
      {event.willClose ? ' (it will close this issue)' : ''}
    </>
  );
}

type Say = (event: TimelineEvent, who: ReactElement, subject: ReactElement) => ReactElement;

const SAYINGS = new Map<string, Say>([
  [
    'labeled',
    (event, who) => (
      <>
        {who} added the <Label label={event.label ?? { name: '' }} /> label
      </>
    ),
  ],
  [
    'unlabeled',
    (event, who) => (
      <>
        {who} removed the <Label label={event.label ?? { name: '' }} /> label
      </>
    ),
  ],
  [
    'assigned',
    (event, who, subject) =>
      event.subject === event.actor ? (
        <>{who} self-assigned this</>
      ) : (
        <>
          {who} assigned {subject}
        </>
      ),
  ],
  [
    'unassigned',
    (_event, who, subject) => (
      <>
        {who} unassigned {subject}
      </>
    ),
  ],
  [
    'renamed',
    (event, who) => (
      <>
        {who} changed the title <del>{event.from}</del> {event.to}
      </>
    ),
  ],
  [
    'closed',
    (event, who) => (
      <>
        {who} {CLOSED_AS[event.message ?? ''] ?? 'closed this'}
      </>
    ),
  ],
  ['reopened', (_event, who) => <>{who} reopened this</>],
  [
    'milestoned',
    (_event, who, subject) => (
      <>
        {who} added this to the {subject} milestone
      </>
    ),
  ],
  [
    'demilestoned',
    (_event, who, subject) => (
      <>
        {who} removed this from the {subject} milestone
      </>
    ),
  ],
  [
    'locked',
    (event, who) => (
      <>
        {who} locked this as <b>{event.message || 'resolved'}</b> and limited the conversation to collaborators
      </>
    ),
  ],
  ['unlocked', (_event, who) => <>{who} unlocked this conversation</>],
  ['pinned', (_event, who) => <>{who} pinned this issue</>],
  ['unpinned', (_event, who) => <>{who} unpinned this issue</>],
  [
    'referenced',
    (event, who) => (
      <>
        {who} <Reference event={event} />
      </>
    ),
  ],
]);

/** One event as a sentence. */
export function EventText({ event }: Readonly<{ event: TimelineEvent }>): ReactElement {
  const who = <b>{event.actor}</b>;
  const say = SAYINGS.get(event.type);
  return say ? say(event, who, <b>{event.subject || 'someone'}</b>) : who;
}

export function Event({ event }: Readonly<{ event: TimelineEvent }>): ReactElement {
  return (
    <EventRow event={event} icon={EVENT_ICONS.get(event.type)}>
      <EventText event={event} />
    </EventRow>
  );
}

export function Timeline({ ctx }: Readonly<{ ctx: IssueCtx }>): ReactElement {
  return <TimelineList items={ctx.detail.items} row={(item, index) => (item.kind === 'event' ? <Event key={`e${index}`} event={item} /> : <IssueComment key={item.id} ctx={ctx} message={item} />)} />;
}
