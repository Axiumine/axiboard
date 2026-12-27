// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An issue's timeline, oldest first, as GitLab's page shows it: the notes, and what happened between them (labels,
// assignees, milestone, a new title, closing and reopening, locks, due dates, mentions elsewhere).
import type { ReactElement } from 'react';
import type { PICONS } from '../../../ui/icons';
import { EventRow, TimelineList } from '../../issues/timeline-parts';
import { IssueComment } from './IssueComment';
import type { IssueCtx } from './issue-actions';
import type { TimelineEvent } from './model';
import { Label } from './parts';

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
  ['confidential', 'gear'],
  ['public', 'gear'],
  ['described', 'pencil'],
  ['due', 'list'],
  ['undue', 'list'],
  ['referenced', 'link'],
]);

type Say = (event: TimelineEvent, who: ReactElement) => ReactElement;

const Chips = ({ event }: Readonly<{ event: TimelineEvent }>): ReactElement => (
  <>
    {(event.labels ?? []).map((label) => (
      <Label key={label.name} label={label} />
    ))}
  </>
);

const plural = (event: TimelineEvent): string => ((event.labels ?? []).length === 1 ? 'label' : 'labels');

const SAYINGS = new Map<string, Say>([
  [
    'labeled',
    (event, who) => (
      <>
        {who} added <Chips event={event} /> {plural(event)}
      </>
    ),
  ],
  [
    'unlabeled',
    (event, who) => (
      <>
        {who} removed <Chips event={event} /> {plural(event)}
      </>
    ),
  ],
  [
    'assigned',
    (event, who) =>
      event.subject === event.actor ? (
        <>{who} self-assigned this</>
      ) : (
        <>
          {who} assigned <b>{event.subject}</b>
        </>
      ),
  ],
  [
    'unassigned',
    (event, who) => (
      <>
        {who} unassigned <b>{event.subject}</b>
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
        {who} closed this{event.message ? ` via ${event.message}` : ''}
      </>
    ),
  ],
  ['reopened', (_event, who) => <>{who} reopened this</>],
  [
    'milestoned',
    (event, who) => (
      <>
        {who} changed the milestone to <b>{event.subject}</b>
      </>
    ),
  ],
  ['demilestoned', (_event, who) => <>{who} removed the milestone</>],
  ['locked', (_event, who) => <>{who} locked the discussion</>],
  ['unlocked', (_event, who) => <>{who} unlocked the discussion</>],
  ['confidential', (_event, who) => <>{who} made this issue confidential</>],
  ['public', (_event, who) => <>{who} made this issue visible to everyone</>],
  ['described', (_event, who) => <>{who} changed the description</>],
  [
    'due',
    (event, who) => (
      <>
        {who} changed the due date to <b>{event.subject}</b>
      </>
    ),
  ],
  ['undue', (_event, who) => <>{who} removed the due date</>],
  [
    'referenced',
    (event, who) => (
      <>
        {who} mentioned this in {event.subject}
      </>
    ),
  ],
]);

/** One event as a sentence; a system note the view has no words for is shown as GitLab wrote it. */
export function EventText({ event }: Readonly<{ event: TimelineEvent }>): ReactElement {
  const who = <b>{event.actor}</b>;
  const say = SAYINGS.get(event.type);
  return say ? (
    say(event, who)
  ) : (
    <>
      {who} {event.message}
    </>
  );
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
