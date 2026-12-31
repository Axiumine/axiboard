// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The "N sessions" badge on a plan item: the sessions that started or ticked it. One session is
// opened by a click, several are listed in a menu.
import type { MouseEvent, ReactElement } from 'react';
import { mountIsland } from '../../app/mount';
import { formatDate } from '../../ui/utils';
import { call } from './shell-page';
import { more } from './tabs-page';
import type { PSession } from './tabs-page';
import { own } from './tabs-calls';
import type { PlanData, PlanLink } from './plan-model';
import type { ShellProject } from './shell-state';
import { present } from '../../../common/present';

type Linked = Array<{ session: PSession; link: PlanLink }>;

const badgeText = (linked: Linked): string => `${linked.length} session${linked.length === 1 ? '' : 's'}`;
const badgeTitle = (linked: Linked): string => linked.map(({ session }) => call.sessionTitle(session)).join('\n');

function clickBadge(linked: Linked, e: { stopPropagation(): void; currentTarget: Element }): void {
  e.stopPropagation();
  if (linked.length === 1) {
    more.selectSession(present(linked[0], 'linked session').session);
    return;
  }
  call.showContextMenu(
    [
      { head: 'Sessions that worked on this' },
      ...linked.map(({ session, link }) => ({
        label: call.sessionTitle(session),
        icon: more.cliIcon(session, 13),
        hint: `${link.kind === 'started' ? 'started' : 'ticked'} · ${formatDate(new Date(link.at))}`,
        onClick: () => more.selectSession(session),
      })),
    ],
    { anchor: e.currentTarget },
  );
}

interface LinkedBadgeProps {
  data: PlanData | null;
  kind: string;
  text: string;
}

/** The badge of an item, or nothing when no known session worked on it. */
export function LinkedBadge({ data, kind, text }: Readonly<LinkedBadgeProps>): ReactElement | null {
  const linked = own.linkedSessions(data, kind, text);
  if (!linked.length) return null;
  return (
    <button type="button" className="ws-plan-links" title={badgeTitle(linked)} onClick={(e: MouseEvent<HTMLButtonElement>) => clickBadge(linked, e)}>
      {badgeText(linked)}
    </button>
  );
}

/** The badge as an element of its own (legacy linkedBadge): the button is the root's container, its click the container's own handler. */
export function linkedBadge(_project: ShellProject, data: PlanData | null, kind: string, text: string): HTMLButtonElement | null {
  const linked = own.linkedSessions(data, kind, text);
  if (!linked.length) return null;
  const badge = document.createElement('button');
  badge.type = 'button';
  badge.className = 'ws-plan-links';
  badge.title = badgeTitle(linked);
  mountIsland(badge, <>{badgeText(linked)}</>, { sync: true });
  badge.onclick = (e) => clickBadge(linked, { stopPropagation: () => e.stopPropagation(), currentTarget: badge });
  return badge;
}
