// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The events of a pull request's timeline, and the commits pushed to it
// (pull-request-detail-view.js: prdEventHtml, prdTimelineHtml). The same markup
// as the legacy builders. conversation.tsx gives them out.
import type { ReactElement } from 'react';
import { Icon, PrdCheckDot, PrdLabel, PrdWhen, str, usePrDeps } from './conversation-base';
import type { PrCommit, PrEvent } from './conversation-types';

const PR_EVENT_ICONS: Record<string, string> = {
  'force-pushed': 'push',
  'base-changed': 'branch',
  renamed: 'pencil',
  closed: 'x',
  reopened: 'refresh',
  merged: 'merge',
  ready: 'check',
  draft: 'pencil',
  'review-requested': 'messages',
  'review-request-removed': 'messages',
  'review-dismissed': 'x',
  labeled: 'tag',
  unlabeled: 'tag',
  assigned: 'file',
  unassigned: 'file',
  'branch-deleted': 'trash',
  'branch-restored': 'branch',
};

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

const code = (text: string | null | undefined): ReactElement => <span className="mono pr-event-ref">{text || ''}</span>;

const subject = (event: PrEvent): ReactElement => <b>{event.subject || 'someone'}</b>;

type EventSentence = (event: PrEvent, who: ReactElement) => ReactElement;

/** The sentence of each kind of event; a kind that is not here says who only. */
const EVENT_SENTENCES = new Map<string, EventSentence>([
  [
    'force-pushed',
    (event, who) => (
      <>
        {who} force-pushed the branch from {code(event.from)} to {code(event.to)}
      </>
    ),
  ],
  [
    'base-changed',
    (event, who) => (
      <>
        {who} changed the base branch from {code(event.from)} to {code(event.to)}
      </>
    ),
  ],
  [
    'renamed',
    (event, who) => (
      <>
        {who} changed the title <del>{str(event.from)}</del> {str(event.to)}
      </>
    ),
  ],
  ['closed', (_event, who) => <>{who} closed this</>],
  ['reopened', (_event, who) => <>{who} reopened this</>],
  [
    'merged',
    (event, who) => (
      <>
        {who} merged commit {code(event.commit)} into {code(event.to)}
      </>
    ),
  ],
  ['ready', (_event, who) => <>{who} marked this pull request as ready for review</>],
  ['draft', (_event, who) => <>{who} marked this pull request as draft</>],
  [
    'review-requested',
    (event, who) => (
      <>
        {who} requested a review from {subject(event)}
      </>
    ),
  ],
  [
    'review-request-removed',
    (event, who) => (
      <>
        {who} removed the review request for {subject(event)}
      </>
    ),
  ],
  [
    'review-dismissed',
    (event, who) => (
      <>
        {who} dismissed {subject(event)}&apos;s review{event.message ? `: ${event.message}` : ''}
      </>
    ),
  ],
  [
    'labeled',
    (event, who) => (
      <>
        {who} added the <PrdLabel label={event.label || { name: '' }} /> label
      </>
    ),
  ],
  [
    'unlabeled',
    (event, who) => (
      <>
        {who} removed the <PrdLabel label={event.label || { name: '' }} /> label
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
          {who} assigned {subject(event)}
        </>
      ),
  ],
  [
    'unassigned',
    (event, who) => (
      <>
        {who} unassigned {subject(event)}
      </>
    ),
  ],
  [
    'branch-deleted',
    (event, who) => (
      <>
        {who} deleted the {code(event.to)} branch
      </>
    ),
  ],
  ['branch-restored', (_event, who) => <>{who} restored the head branch</>],
]);

/** One event of the timeline as a sentence. */
export function PrdEventText({ event }: Readonly<{ event: PrEvent }>): ReactElement {
  const who = <b>{event.actor || 'ghost'}</b>;
  const sentence = EVENT_SENTENCES.get(event.type);
  return sentence ? sentence(event, who) : who;
}

export function PrdEvent({ event, now = new Date() }: Readonly<{ event: PrEvent; now?: Date | undefined }>): ReactElement {
  const iconName = PR_EVENT_ICONS[event.type];
  return (
    <div className={`pr-event pr-event--${event.type}`}>
      <span className="pr-event-icon">{iconName ? <Icon name={iconName} size={12} /> : null}</span>
      <span className="pr-event-text">
        <PrdEventText event={event} />
      </span>
      <PrdWhen iso={event.createdAt} now={now} />
    </div>
  );
}

export function PrdCommitsGroup({ commits, now = new Date() }: Readonly<{ commits: PrCommit[]; now?: Date | undefined }>): ReactElement {
  const author = commits.at(0)?.author;
  const same = commits.every((c) => c.author === author);
  const iconFn = usePrDeps().icons.push;
  return (
    <div className="pr-event pr-event--commits">
      <span className="pr-event-icon">{iconFn ? <Icon name="push" size={12} /> : null}</span>
      <div className="pr-event-body">
        <span className="pr-event-text">
          {same ? <b>{author}</b> : 'Commits were'} added {plural(commits.length, 'commit')}
        </span>
        <PrdWhen iso={commits.at(-1)?.createdAt} now={now} />
        {commits.map((c, i) => (
          <div key={i} className="pr-event-commit">
            <PrdCheckDot state={c.checks} />
            <span className="pr-event-commit-title" title={c.headline}>
              {c.headline}
            </span>
            <span className="mono pr-event-ref">{c.short}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
