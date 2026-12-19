// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the timeline of an issue draws the same on the GitHub tab and the GitLab one: the row of an event and the list.
import type { ReactElement, ReactNode } from 'react';
import type { PICONS } from '../../ui/icons';
import { When } from '../pull-requests/commits-checks';
import { Icon } from './parts';

/** An event between the comments: its icon, its sentence and when it happened. */
export function EventRow({ event, icon, children }: Readonly<{
  event: { type: string; createdAt: string | null };
  icon: keyof typeof PICONS | undefined;
  children: ReactNode;
}>): ReactElement {
  return (
    <div className={`pr-event pr-event--${event.type}`}>
      <span className="pr-event-icon">{icon ? <Icon name={icon} size={12} /> : null}</span>
      <span className="pr-event-text">{children}</span>
      <When iso={event.createdAt} />
    </div>
  );
}

/** The timeline, oldest first: each item drawn by `row`, which gives the element its key. */
export function TimelineList<Item>({ items, row }: Readonly<{ items: readonly Item[]; row: (item: Item, index: number) => ReactElement }>): ReactElement {
  return <div className="pr-timeline">{items.map(row)}</div>;
}
